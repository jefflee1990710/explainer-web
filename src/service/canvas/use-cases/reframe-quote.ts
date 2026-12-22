import { head } from '@vercel/blob';
import { ObjectId } from 'mongodb';
import { z } from 'zod';
import { getDb } from '@/dao/mongo';
import type { CanvasJob } from '@/model/canvas';
import { acceptedCanvasAgentImageUrl } from '@/service/canvas-agent/chat-images';
import { runningFlows } from '../core/active-flows';
import { cameraV1Schema, DEPTH_ESTIMATION_MODEL_ID, DEPTH_REFRAME_MODEL_ID, prepareReframeRun, reframeEditorVersion } from '../core/depth-reframe';
import { resolveNodeInputs, validateEdgeConnection } from '../core/graph';
import { findCanvasModel } from '../catalog/model-catalog';
import { toolConstraintIssues } from '../core/tool-constraints';
import { nodeRestrictionIssues } from '../core/model-restrictions';
import { busyUpstreamModelIds } from '../execution/flow/upstream';
import { resolveDeps, type CanvasExecutorDeps } from '../execution/jobs/deps';
import { prepareCanvasQuote } from '../execution/jobs/prepare-quote';
import { canvasProviderAdapter } from '../execution/providers';
import { readCanvasImageBytes } from '../execution/depth-estimation';
import { fingerprint, inspectReframe, reframeGraphVersion } from '../execution/reframe-snapshot';

const objectId = z.string().regex(/^[a-f0-9]{24}$/);
const version = z.string().regex(/^[a-f0-9]{64}$/);
const request = z.strictObject({ canvasId: objectId, nodeId: z.string().min(1).max(256), camera: cameraV1Schema,
  snapshotUrl: z.string().url().max(2048), originalVersion: version, depthVersion: version, editorVersion: version });
export type ReframeInput = z.infer<typeof request>;
export type ReframeQuote = { _id: ObjectId; user: string; input: ReframeInput; digest: string; expiresAt: Date; costUsd: number };
type Store = {
  save(q: ReframeQuote): Promise<void>;
  read(id: ObjectId): Promise<ReframeQuote | null>;
  upload(path: string): Promise<{ url: string; uploadedAt: Date; contentType: string }>;
};
const collection = async () => (await getDb()).collection<ReframeQuote>('canvas_reframe_quotes');
const mongo: Store = {
  upload: head,
  async save(q) {
    const quotes = await collection();
    await quotes.createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0 });
    await quotes.insertOne(q);
  },
  async read(_id) { return (await collection()).findOne({ _id }); },
};

export function reframeService(overrides?: Partial<CanvasExecutorDeps>, store = mongo) {
  const deps = resolveDeps(overrides);
  async function prepare(user: string, input: ReframeInput) {
    const { canvasId, nodeId, snapshotUrl, camera } = input;
    const project = await deps.findCanvasProject(new ObjectId(canvasId),user);
    const node = project?.nodes.find(n => n.id === nodeId);
    if (!project || node?.type !== 'model' || node.data.modelId !== DEPTH_REFRAME_MODEL_ID ||
        project.outputLocks?.some(l => l.nodeId === nodeId) || ['running','queued'].includes(node.data.status ?? '') ||
        busyUpstreamModelIds(project.nodes,project.edges,nodeId,runningFlows(project)).length) throw Error('Canvas unavailable or changed');
    const catalog = await deps.getCatalog();
    const spec = findCanvasModel(DEPTH_REFRAME_MODEL_ID, catalog);
    const edges = project.edges.filter(e => e.target === nodeId);
    // Revalidate saved wires, including media types, before accepting a snapshot.
    for (const edge of edges) {
      const source = project.nodes.find(n => n.id === edge.source);
      if (source?.data.status === 'failed' || !validateEdgeConnection(project.nodes,
          project.edges.filter(e => e !== edge), edge, catalog).valid) throw Error('Invalid source');
    }
    const check = resolveNodeInputs(nodeId,project.nodes,project.edges,catalog);
    const { originalImage, depthMap, refImages } = check.inputs;
    if (!spec || !check.ok || !originalImage || !depthMap || toolConstraintIssues(node,edges,catalog).length ||
        edges.filter(e => e.targetHandle === 'refImages').length !== refImages.length ||
        spec.inputs.some(port => edges.filter(e => e.targetHandle === port.id).length > (port.multiple ? port.maxConnections : 1))) throw Error('Invalid reconstruction inputs');
    if (input.editorVersion !== await reframeEditorVersion(node.data, check.inputs)) throw Error('Scene changed');
    const url = new URL(snapshotUrl);
    if (!acceptedCanvasAgentImageUrl(snapshotUrl,user) || !/^\/canvas\/uploads\/[^/]+\/[\w-]+\.png$/.test(url.pathname) || url.search || url.hash) throw Error('Invalid snapshot owner');
    // Resolve by pathname against our own store, not an arbitrary public Blob host.
    const upload = await store.upload(url.pathname.slice(1));
    if (upload.url !== snapshotUrl || upload.contentType !== 'image/png' || deps.now().getTime() - upload.uploadedAt.getTime() > 900_000) throw Error('Invalid or expired upload');
    const source = project.nodes.find(n => n.id === edges.find(e => e.targetHandle === 'depthMap')?.source);
    const derivedFrom = source?.data.outputMeta?.url === depthMap ? source.data.outputMeta.derivedFrom : undefined;
    if (source?.data.modelId === DEPTH_ESTIMATION_MODEL_ID) {
      const id = objectId.parse(source.data.lastJobId);
      const [job] = await deps.findCanvasJobsByIds(project._id,user,[new ObjectId(id)]);
      if (!derivedFrom || job?.status !== 'completed' || job.nodeId !== source.id || job.modelId !== DEPTH_ESTIMATION_MODEL_ID || job.outputUrl !== depthMap || job.inputSnapshot?.derivedFrom !== derivedFrom) throw Error('Unknown depth source');
    }
    const versions = await inspectReframe(snapshotUrl,originalImage,depthMap,derivedFrom,deps.depth);
    if (input.originalVersion !== versions.originalVersion || input.depthVersion !== versions.depthVersion) throw Error('Scene changed');
    const cameraSources = { originalImage,depthMap,...(derivedFrom ? { derivedFrom } : {}) };
    const { aspectRatio } = versions;
    const data = { ...node.data, aspectRatio, presetId: aspectRatio, toolParams: { ...node.data.toolParams, camera, cameraSources, snapshotUrl } };
    const run = prepareReframeRun({ ...node,data },check.inputs,catalog);
    if (!run.ok) throw Error(run.reason);
    const { spec: activeSpec, inputs: activeInputs } = run;
    const target = { ...node, data: { ...data, modelId: activeSpec.id } };
    const adapter = canvasProviderAdapter(activeSpec.provider);
    if (!adapter || adapter.credentialError?.(activeSpec,deps) || adapter.validateInputs?.(activeSpec,target,activeInputs)?.ok === false ||
        nodeRestrictionIssues(target,[],activeSpec,catalog).length) throw Error('Image model unavailable');
    const quote = await prepareCanvasQuote({ node:target,spec,activeSpec,inputs:check.inputs,activeInputs,catalog,clerkUserId:user },deps);
    if (!quote.ok || !(quote.costUsd > 0)) throw Error('Invalid image price');
    const referenceVersions = [versions.snapshotVersion, versions.originalVersion];
    for (const ref of activeInputs.refImages.slice(2)) referenceVersions.push(fingerprint(await readCanvasImageBytes(ref,deps.depth)));
    const graphVersion = reframeGraphVersion(project,nodeId);
    const inputSnapshot = { ...activeInputs, ...versions, referenceVersions, snapshotUrl, resolution: data.resolution,
      presetId: aspectRatio, executionNodeData: data, toolParams: data.toolParams };
    const digest = fingerprint({ user,input,graphVersion,inputSnapshot,model:activeSpec,quote });
    const nodes = project.nodes.filter(n => edges.some(e => e.source === n.id));
    return { inputSnapshot, graphVersion, digest, activeSpec, costUsd:quote.costUsd, nodes, edges, cameraSources };
  }
  return {
    async quote(user: string, raw: ReframeInput) {
      const input = request.parse(raw);
      const { digest,costUsd } = await prepare(user,input);
      const _id = new ObjectId();
      await store.save({ _id,user,input,digest,costUsd,expiresAt:new Date(deps.now().getTime()+300_000) });
      return { quoteId:_id.toHexString(),costUsd };
    },
    async confirm(user: string, quoteId: string) {
      // Quote identity doubles as the unique job key, even across processes and retries.
      const _id = new ObjectId(objectId.parse(quoteId));
      const replay = async () => {
        const existing = await deps.findCanvasJobById?.(_id);
        if (!existing) return false;
        if (existing.clerkUserId !== user || existing.inputSnapshot?.reframeQuoteId !== quoteId ||
            !await deps.findCanvasProject(existing.canvasId,user)) throw Error('Invalid confirmation');
        return true;
      };
      if (await replay()) return { jobId:quoteId };
      const q = await store.read(_id);
      if (!q || q.user !== user || q.expiresAt <= deps.now()) {
        if (await replay()) return { jobId:quoteId };
        throw Error('Quote expired');
      }
      try {
        const { digest, activeSpec, costUsd, inputSnapshot, graphVersion, nodes, edges, cameraSources } = await prepare(user,q.input);
        const now = deps.now();
        if (q.digest !== digest || q.costUsd !== costUsd || q.expiresAt <= now) throw Error('Quote changed');
        const job: CanvasJob = { _id,canvasId:new ObjectId(q.input.canvasId),nodeId:q.input.nodeId,clerkUserId:user,
          provider:activeSpec.provider,modelId:activeSpec.id,providerModelId:activeSpec.providerModelId,presetId:inputSnapshot.aspectRatio,
          status:'queued',outputKind:'image',chargedUsd:costUsd,inputSnapshot:{ ...inputSnapshot,reframeQuoteId:quoteId },createdAt:now,updatedAt:now };
        if (!await deps.persistCanvasSubmission(job,undefined,{ nodes,edges,reframe:{ graphVersion,digest,camera:q.input.camera,cameraSources } })) throw Error('Canvas changed');
        await deps.enqueueCanvasNodeWorkerTask?.(_id,job.modelId);
      } catch (error) {
        if (!await replay()) throw error;
      }
      return { jobId:quoteId };
    },
  };
}
