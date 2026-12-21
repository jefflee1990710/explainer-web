import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { ObjectId } from "mongodb";
import type { CanvasJob, CanvasProject } from "@/model/canvas";
import { STATIC_CANVAS_MODELS } from "@/service/canvas/catalog/model-catalog";
import { submitCanvasNodeJob, pollCanvasJobs, dispatchQueuedCanvasJobById } from "./executor";
import type { CanvasExecutorDeps } from "./jobs/deps";
import { markJobCompleted, markJobFailed } from "./job-ledger";
import { executeCanvasFlowTask, startCanvasFlowRun, startCanvasNodeAfterUpstream } from "./flow/run";
import { pollCanvasFlowForClient, runCanvasNodeWithPreSave, runCanvasFlowWithPreSave } from "./runtime";
import type { WorkerTask } from "@/model/worker-task";

function fixture() {
  const now = new Date();
  const project: CanvasProject = {
    _id: new ObjectId(), clerkUserId: "owner", editorUserIds: ["editor"], title: "Shared",
    nodes: [{ id: "image", type: "model", position: { x: 0, y: 0 }, data: { modelId: "google:gemini-nano-banana-2.1", prompt: "A cat" } }],
    edges: [], viewport: { x: 0, y: 0, zoom: 1 }, createdAt: now, updatedAt: now,
  };
  const charges: string[] = [], refunds: string[] = [];
  const jobs: CanvasJob[] = [];
  let claimed = false;
  const deps: Partial<CanvasExecutorDeps> = {
    claimCanvasDispatch: async () => true,
    persistCanvasSubmission: async (job) => {
      if (!await deps.claimCanvasNode!(job.canvasId,job.clerkUserId,job.nodeId,job._id.toHexString(),job.flowRunId)) return false;
      try {
        await deps.insertCanvasJob!(job);
        await deps.consumeCreditUsd!(job.clerkUserId,job.chargedUsd);
        return true;
      } catch (error) { claimed=false; throw error; }
    },
    findCanvasProject: async (_id, uid) => uid === project.clerkUserId || project.editorUserIds?.includes(uid) ? project : null,
    getCatalog: async () => [...STATIC_CANVAS_MODELS],
    hasGoogleStudioKey: () => true,
    getUserCreditUsd: async () => 10,
    findCompletedJobOutputs: async () => [],
    claimCanvasNode: async () => { if (claimed || !project.editorUserIds?.includes("editor")) return false; claimed = true; return true; },
    releaseCanvasNodeClaim: async () => { claimed = false; },
    consumeCreditUsd: async (uid) => { charges.push(uid); return "spend"; },
    refundCreditUsd: async (uid) => { refunds.push(uid); },
    insertCanvasJob: async (job) => { jobs.push(job); },
    updateCanvasJob: async () => {},
    updateCanvasNodeState: async () => {},
    enqueueCanvasNodeWorkerTask: async () => {},
    now: () => now,
  };
  return { project, deps, charges, refunds, jobs };
}

// These tests use in-memory database/wallet boundaries; no provider is dispatched.
describe("shared canvas execution", () => {
  it("charges the editor once when two submissions race for one node", async () => {
    const { project, deps, charges, jobs } = fixture();
    const input = { canvasId: project._id.toHexString(), clerkUserId: "editor", nodeId: "image", queueToWorker: true };
    const results = await Promise.all([submitCanvasNodeJob(input, deps), submitCanvasNodeJob(input, deps)]);
    assert.equal(results.filter((r) => r.ok).length, 1);
    assert.deepEqual(charges, ["editor"]);
    assert.equal(jobs[0]?.clerkUserId, "editor");
  });

  it("rechecks membership at the atomic claim before any payment", async () => {
    const { project, deps, charges } = fixture();
    deps.getCatalog = async () => { project.editorUserIds = []; return [...STATIC_CANVAS_MODELS]; };
    const result = await submitCanvasNodeJob({ canvasId: project._id.toHexString(), clerkUserId: "editor", nodeId: "image", queueToWorker: true }, deps);
    assert.equal(result.ok, false);
    assert.deepEqual(charges, []);
  });

  it("rejects a forged flow ID and another payer's active flow before charging", async () => {
    for (const flowRunId of ["wrong", "flow-owner"]) {
      const { project, deps, charges } = fixture();
      project.activeFlowRun = { flowRunId: "flow-owner", runnerUserId: "owner", status: "running", waves: [["image"]], waveIndex: 0, currentWave: 1, totalWaves: 1, activeWaveJobIds: [], failedNodeIds: [], startedAt: new Date(), updatedAt: new Date() };
      const result = await submitCanvasNodeJob({ canvasId: project._id.toHexString(), clerkUserId: "editor", nodeId: "image", flowRunId, queueToWorker: true }, deps);
      assert.equal(result.ok, false);
      assert.deepEqual(charges, []);
    }
  });

  it("accepts Scro tools and charges the editor", async () => {
    const { project, deps, charges } = fixture();
    project.nodes[0]!.data.modelId = "scro:tts";
    const result = await submitCanvasNodeJob({ canvasId: project._id.toHexString(), clerkUserId: "editor", nodeId: "image", queueToWorker: true }, deps);
    assert.equal(result.ok, true);
    assert.deepEqual(charges, ['editor']);
  });

  it('accepts Scro tools and charges the owner on a shared graph', async()=>{
    const {project,deps,charges}=fixture(); project.nodes[0]!.data.modelId='scro:tts';
    const result=await submitCanvasNodeJob({canvasId:String(project._id),clerkUserId:'owner',nodeId:'image',queueToWorker:true},deps);
    assert.equal(result.ok,true); assert.deepEqual(charges,['owner']);
  });
  it('rejects an editor-forged private reference before charging the owner', async () => {
    const { project, deps, charges } = fixture();
    project.nodes[0]!.data.modelId = 'scro:life';
    project.nodes[0]!.data.toolParams = { characterId: String(new ObjectId()) };
    const result = await submitCanvasNodeJob({ canvasId: String(project._id), clerkUserId: 'owner', nodeId: 'image', queueToWorker: true }, deps);
    assert.equal(result.ok, false);
    assert.deepEqual(charges, []);
  });

  it('rejects an ungranted raw voice after valid text substitution before charging', async () => {
    const { project, deps, charges } = fixture();
    project.nodes[0]!.data.modelId = 'scro:tts';
    project.nodes[0]!.data.prompt = '{{script}}';
    project.nodes[0]!.data.toolParams = { ttsVoiceId: 'untrusted-raw-voice' };
    project.nodes.push({id:'settings',type:'settings',position:{x:0,y:0},data:{settings:{vars:{script:'Hello'}}}});
    project.edges.push({id:'settings-edge',source:'settings',target:'image',sourceHandle:'settings',targetHandle:'settings'});
    const result = await submitCanvasNodeJob({canvasId:String(project._id),clerkUserId:'owner',nodeId:'image',queueToWorker:true},deps);
    assert.equal(result.ok,false);
    assert.deepEqual(charges,[]);
  });

  it('accepts an owner-granted voice for an editor and dispatches the paid snapshot', async () => {
    const {project,deps,charges,jobs}=fixture();
    project.nodes[0].data={modelId:'scro:tts',prompt:'Hello',toolParams:{ttsVoiceId:'shared-private-voice'}};
    project.resourceGrants=[{kind:'voice',id:'shared-private-voice',ownerUserId:'owner'}];
    deps.ownsCanvasResource=async(kind,id,owner)=>kind==='voice' && id==='shared-private-voice' && owner==='owner';
    const result=await submitCanvasNodeJob({canvasId:String(project._id),clerkUserId:'editor',nodeId:'image',queueToWorker:true},deps);
    assert.equal(result.ok,true);
    assert.deepEqual(charges,['editor']);
    let synthesized=0;
    deps.findCanvasJobById=async()=>jobs[0];
    deps.findTrustedJobProject=async()=>project;
    deps.executeScroSyncNode=async(params)=>{synthesized++;assert.equal(params.node.data.toolParams?.ttsVoiceId,'shared-private-voice');return {outputUrl:'https://example.com/voice.mp3',outputKind:'audio'};};
    await dispatchQueuedCanvasJobById(jobs[0]._id,deps);
    assert.equal(synthesized,1);
  });

  it('checks frame membership and canvas binding before any debit', async()=>{
    for (const modelId of ['scro:explainer-frame', 'scro:director-frame']) {
    for(const runner of ['owner','editor','outsider']) {
      for(const sameCanvas of [true,false]) {
        const {project,deps,charges}=fixture();
        project.nodes[0].data={modelId,prompt:'Opening',toolParams:{plannerVideoId:String(new ObjectId()),clipNumber:1}};
        deps.findCanvasFrameProject = async (_video, canvas) => sameCanvas && canvas.equals(project._id) ? {
          skillSlug: 'cartoon-explainer-video-director', styleId: 'realistic',
          phaseA: { clips: [{ clipNumber: 1, durationSeconds: 5 }] },
        } : null;
        const result=await submitCanvasNodeJob({canvasId:String(project._id),clerkUserId:runner,nodeId:'image',queueToWorker:true},deps);
        assert.equal(result.ok,runner!=='outsider' && sameCanvas,`${runner}/${sameCanvas}`);
        if (result.ok) assert.equal(result.job.chargedUsd, 0.0907);
        assert.deepEqual(charges,runner!=='outsider' && sameCanvas?[runner]:[]);
      }
    }
    }
  });

  it('rejects invalid frame IDs before lookup or debit', async () => {
    for (const modelId of ['scro:explainer-frame', 'scro:director-frame']) {
      const { project, deps, charges } = fixture();
      project.nodes[0].data = { modelId, prompt: 'Opening', toolParams: { plannerVideoId: 'invalid', clipNumber: 1 } };
      deps.findCanvasFrameProject = async () => assert.fail('invalid IDs must not reach persistence');
      const result = await submitCanvasNodeJob({ canvasId: String(project._id), clerkUserId: 'editor', nodeId: 'image', queueToWorker: true }, deps);
      assert.equal(result.ok, false);
      assert.deepEqual(charges, []);
    }
  });

  it("does not hydrate an old completion over a newer running upstream job", async () => {
    const { project, deps } = fixture();
    const oldId = new ObjectId();
    project.nodes.push({ id: "upstream", type: "model", position: { x: 0, y: 0 }, data: { modelId: "google:gemini-nano-banana-2.1", status: "running", lastJobId: new ObjectId().toHexString() } });
    const old: CanvasJob = { _id: oldId, canvasId: project._id, nodeId: "upstream", clerkUserId: "owner", provider: "google", modelId: "google:gemini-nano-banana-2.1", providerModelId: "fake", status: "completed", inputSnapshot: {}, chargedUsd: 0.1, outputUrl: "https://example.com/old.png", outputKind: "image", createdAt: new Date(), updatedAt: new Date() };
    deps.findCompletedJobOutputs = async () => [old];
    const patches: string[] = [];
    deps.updateCanvasNodeState = async (p) => { patches.push(p.nodeId); };
    await submitCanvasNodeJob({ canvasId: project._id.toHexString(), clerkUserId: "editor", nodeId: "image", queueToWorker: true }, deps);
    assert.equal(patches.includes("upstream"), false);
  });

  it("does not read jobs or call providers after membership is revoked", async () => {
    const { project, deps } = fixture();
    project.editorUserIds = [];
    deps.findCanvasJobsByIds = async () => { throw new Error("unauthorized job query"); };
    const result = await pollCanvasJobs({ canvasId: project._id.toHexString(), clerkUserId: "editor", jobIds: [new ObjectId().toHexString()] }, deps);
    assert.deepEqual(result.jobs, []);
  });

  it("settles with a trusted job guard and refunds the persisted payer", async () => {
    const { project, deps, jobs, refunds } = fixture();
    await submitCanvasNodeJob({ canvasId: project._id.toHexString(), clerkUserId: "editor", nodeId: "image", queueToWorker: true }, deps);
    const job = jobs[0]!;
    project.editorUserIds = [];
    const patches: unknown[] = [];
    deps.updateCanvasNodeState = async (p) => { patches.push(p); };
    deps.claimCanvasJobRefund = async () => job;
    await markJobCompleted(job, { outputUrl: "https://example.com/image.png", outputKind: "image" }, deps);
    await markJobFailed(job, "failure", deps);
    assert.deepEqual(refunds, ["editor"]);
    for (const patch of patches) assert.equal((patch as { expectedJobId?: string }).expectedJobId, job._id.toHexString());
  });

  it("dispatches accepted jobs after revocation using the paid snapshot, not another editor's changes", async () => {
    const { project, deps, jobs } = fixture();
    project.nodes[0]!.data.resolution = "1k";
    project.nodes[0]!.data.aspectRatio = "1:1";
    await submitCanvasNodeJob({ canvasId: project._id.toHexString(), clerkUserId: "editor", nodeId: "image", queueToWorker: true }, deps);
    project.editorUserIds = [];
    project.nodes[0]!.data.resolution = "4k";
    project.nodes[0]!.data.aspectRatio = "16:9";
    deps.findCanvasJobById = async () => jobs[0]!;
    deps.findTrustedJobProject = async () => project;
    let request: { resolution?: string; aspectRatio?: string } | undefined;
    deps.submitGoogleStudioImage = async (input) => { request = input; return { request_id: "fake", status: "completed", images: [{ url: "https://example.com/image.png" }] }; };
    deps.persistMedia = async (url) => url;
    const result = await dispatchQueuedCanvasJobById(jobs[0]!._id, deps);
    assert.equal(result?.status, "completed");
    assert.equal(request?.resolution, "1k");
    assert.equal(request?.aspectRatio, "1:1");
  });

  it("aborts submission without debit or refund when job insertion fails", async () => {
    const { project, deps, charges, refunds } = fixture();
    deps.insertCanvasJob = async () => { throw new Error("database unavailable"); };
    deps.findCanvasJobById = async () => null;
    const result = await submitCanvasNodeJob({ canvasId: project._id.toHexString(), clerkUserId: "editor", nodeId: "image", queueToWorker: true }, deps);
    assert.equal(result.ok, false);
    assert.deepEqual(charges, []);
    assert.deepEqual(refunds, []);
    assert.equal(await deps.claimCanvasNode!(project._id, "editor", "image", new ObjectId().toHexString()), true);
  });

  it("lets an authorized owner see an editor's jobs and returns the owner's balance", async () => {
    const { project, deps, jobs } = fixture();
    await submitCanvasNodeJob({ canvasId: project._id.toHexString(), clerkUserId: "editor", nodeId: "image", queueToWorker: true }, deps);
    jobs[0]!.status = "completed";
    deps.findCanvasJobsByIds = async () => jobs;
    deps.getUserCreditUsd = async (uid) => uid === "owner" ? 42 : 9;
    const result = await pollCanvasJobs({ canvasId: project._id.toHexString(), clerkUserId: "owner", jobIds: [jobs[0]!._id.toHexString()] }, deps);
    assert.equal(result.jobs[0]?.clerkUserId, "editor");
    assert.equal(result.creditUsd, 42);
  });

  it("persists the initiating editor as flow runner", async () => {
    const { project } = fixture();
    const result = await startCanvasFlowRun({ clerkUserId: "editor", canvasId: project._id.toHexString() }, {
      findCanvasProject: async () => project, setActiveFlowRun: async () => true, scheduleFlowTask: async () => {},
    });
    assert.equal(result.ok, true);
    if (result.ok) assert.equal(result.activeFlowRun.runnerUserId, "editor");
  });

  it("rejects cross-payer append even when the requested node is already scheduled", async () => {
    const { project } = fixture();
    project.activeFlowRun = { flowRunId: "flow-owner", runnerUserId: "owner", status: "running", waves: [["image"]], waveIndex: 0, currentWave: 1, totalWaves: 1, activeWaveJobIds: [], failedNodeIds: [], startedAt: new Date(), updatedAt: new Date() };
    const result = await startCanvasNodeAfterUpstream({ clerkUserId: "editor", canvasId: project._id.toHexString(), nodeId: "image" }, { findCanvasProject: async () => project });
    assert.equal(result?.ok, false);
  });

  for (const retry of [true, false]) it(`runs independently as the editor without changing another payer's workflow (retry=${retry})`, async () => {
    const { project, deps, charges, jobs } = fixture();
    project.nodes[0].data.status = retry ? 'failed' : 'idle';
    const run = project.activeFlowRun = { flowRunId: 'flow-owner', runnerUserId: 'owner', status: 'running',
      waves: [[retry ? 'image' : 'other']], waveIndex: 0, currentWave: 1, totalWaves: 1,
      activeWaveJobIds: [], failedNodeIds: retry ? ['image'] : [], startedAt: new Date(), updatedAt: new Date() };
    const result = await runCanvasNodeWithPreSave({ clerkUserId: 'editor', canvasId: String(project._id), nodeId: 'image' }, {
      startCanvasNodeAfterUpstream: input => startCanvasNodeAfterUpstream(input, { findCanvasProject: async () => project }),
      submitCanvasNodeJob: input => submitCanvasNodeJob(input, deps),
    });
    assert.equal(result.ok, true);
    assert.deepEqual(charges, ['editor']);
    assert.equal(jobs[0]?.flowRunId, undefined);
    assert.equal(jobs[0]?.clerkUserId, 'editor');
    assert.equal(project.activeFlowRun, run);
    assert.equal(run.runnerUserId, 'owner');
  });

  it('does not bypass an active job or an approved quote when retrying another payer\'s failed node', async () => {
    for (const approved of [false, true]) {
      const { project, deps, charges } = fixture();
      project.nodes[0].data.status = approved ? 'failed' : 'running';
      project.activeFlowRun = { flowRunId: 'flow-owner', runnerUserId: 'owner', status: 'running',
        waves: [['image']], waveIndex: 0, currentWave: 1, totalWaves: 1, activeWaveJobIds: [],
        failedNodeIds: ['image'], startedAt: new Date(), updatedAt: new Date(),
        ...(approved ? { assistantApproval: { settings: '', costs: {} } } : {}) };
      const result = await runCanvasNodeWithPreSave({ clerkUserId: 'editor', canvasId: String(project._id), nodeId: 'image' }, {
        startCanvasNodeAfterUpstream: input => startCanvasNodeAfterUpstream(input, { findCanvasProject: async () => project }),
        submitCanvasNodeJob: input => submitCanvasNodeJob(input, deps),
      });
      assert.equal(result.ok, false);
      assert.deepEqual(charges, []);
    }
  });

  it("refuses a worker task whose identity differs from the persisted runner", async () => {
    const { project } = fixture();
    project.activeFlowRun = { flowRunId: "flow-editor", runnerUserId: "editor", status: "running", waves: [["image"]], waveIndex: 0, currentWave: 1, totalWaves: 1, activeWaveJobIds: [], failedNodeIds: [], startedAt: new Date(), updatedAt: new Date() };
    const task: WorkerTask = { _id: new ObjectId(), kind: "canvas_flow", lane: "cpu", status: "in_progress", attempts: 1, maxAttempts: 5, nextAttemptAt: new Date(), createdAt: new Date(), updatedAt: new Date(), targetId: project._id.toHexString(), payload: { clerkUserId: "owner", flowRunId: "flow-editor" } };
    const result = await executeCanvasFlowTask(task, { findCanvasProject: async () => project, claimFlowStep: async () => { throw new Error("wrong payer claimed step"); } });
    assert.equal(result.outcome, "completed");
  });

  it("uses the persisted runner, not an observing owner, during local flow polling", async () => {
    const { project } = fixture();
    project.activeFlowRun = { flowRunId: "flow-editor", runnerUserId: "editor", status: "running", waves: [], waveIndex: 0, currentWave: 0, totalWaves: 0, activeWaveJobIds: [], failedNodeIds: [], startedAt: new Date(), updatedAt: new Date() };
    let payer: unknown;
    await pollCanvasFlowForClient({ clerkUserId: "owner", canvasId: project._id.toHexString() }, {
      findCanvasProject: async () => project, shouldUseWorkerQueueOnly: () => false,
      executeCanvasFlowTask: async (task) => { payer = task.payload?.clerkUserId; return { outcome: "completed" }; },
      healFinishedCanvasRuns: async (_uid, _id, nodes) => nodes, readUserCreditUsd: async () => 10,
    });
    assert.equal(payer, "editor");
  });

  for (const mode of ['node', 'flow'] as const) it(`saves based shared ${mode} intent before execution`, async () => {
    const { project } = fixture(); let committed = false;
    const before = {nodes:project.nodes,edges:project.edges,groups:[]};
    const input = {clerkUserId:'editor',canvasId:String(project._id),nodeId:'image',before,nodes:project.nodes,edges:[]};
    const run = {flowRunId:'f',runnerUserId:'editor',status:'running' as const,waves:[],waveIndex:0,currentWave:0,totalWaves:0,activeWaveJobIds:[],failedNodeIds:[],startedAt:new Date(),updatedAt:new Date()};
    const deps = {findCanvasProject:async()=>project, commitGraphEdit:async()=>{committed=true;return {project,conflicts:0,applied:true};},startCanvasNodeAfterUpstream:async()=>({ok:true as const,activeFlowRun:run,waitingOn:[]}),startCanvasFlowRun:async()=>({ok:true as const,activeFlowRun:run}),readUserCreditUsd:async()=>5};
    const result=mode==='node'?await runCanvasNodeWithPreSave(input,deps):await runCanvasFlowWithPreSave(input,deps);
    assert.equal(result.ok,true);assert.equal(committed,true);
  });
  for (const mode of ["node", "flow"] as const) it(`rejects unbased shared ${mode} pre-save without modifying graph or viewport`, async () => {
    const { project } = fixture();
    const input = { clerkUserId: "owner", canvasId: project._id.toHexString(), nodeId: "image", nodes: [], viewport: { x: 99, y: 99, zoom: 2 } };
    const deps = { findCanvasProject: async () => project, saveCanvasProject: async () => { throw new Error("unbased shared overwrite"); } };
    const result = mode === "node" ? await runCanvasNodeWithPreSave(input, deps) : await runCanvasFlowWithPreSave(input, deps);
    assert.equal(result.ok, false);
  });
});
