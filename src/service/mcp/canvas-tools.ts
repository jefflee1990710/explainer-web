import { getAppUrl } from "@/util/app-url";
import { createHash } from "node:crypto";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { ObjectId } from "mongodb";
import { z } from "zod";
import { canvasAgentMessagesCollection } from "@/dao";
import type { AppUser } from "@/model/user";
import type { McpApiKey } from "@/model/mcp";
import type { CanvasProject } from "@/model/canvas";
import type { CanvasAgentGraph } from "@/model/canvas-agent";
import { serializeCanvasProject, serializeCanvasQuote } from "@/presentation/serialize/canvas";
import {
  listPersonalWorkflows,
  savePersonalWorkflow,
  loadPersonalWorkflow,
} from "@/presentation/actions/canvas-personal-workflows";
import { getCanvasModelCatalog } from "@/service/canvas/catalog/model-catalog";
import { commitGraphEdit, readOwnedCanvas } from "@/service/canvas/use-cases/graph-edit";
import { createCanvasProject, listCanvasLibraryAssets } from "@/service/canvas/use-cases/projects";
import { notifyGraphSaved } from "@/service/canvas/use-cases/notify-graph-saved";
import { computeExecutionWaves } from "@/service/canvas/core/graph";
import { canvasGroupsForProject } from "@/service/canvas/core/groups";
import { encodeScdl, decodeScdl } from "@/service/canvas/core/scdl/codec";
import {
  expandWorkflow,
  captureWorkflow,
  importWorkflow,
  portableWorkflow,
} from "@/service/canvas/core/scdl/workflows";
import {
  executionFingerprint,
  quoteCanvasAgentExecution,
} from "@/service/canvas-agent/execution-confirmation";
import { requestExecution } from "@/service/canvas-agent/execution-request";
import { assertNoNewDirectors } from "@/service/canvas-agent/director-policy";
import { graphDelta } from "@/service/canvas-agent/reconcile";
import { createWorkingGraph } from "@/service/canvas-agent/working-graph";
import { signingSecret, selection, choices, selectionField } from "./canvas-selection";
import { applyOperation, operations } from "./canvas-operations";
import { retryOutput } from "./canvas-outputs";
import { toolInvocation } from "./wallet-usage";
import { wrapTool } from "./wrap-tool";

const id = z.string().regex(/^[a-f\d]{24}$/);
const name = z.string().trim().min(1).max(80);
const revision = z.string().length(64).describe("From canvas_read. Re-read after every edit.");
function target() {
  const value = toolInvocation.getStore()?.canvasId;
  if (!value) throw Error("Select a canvas first");
  return value;
}
function graphRevision(p: CanvasProject) {
  return createHash("sha256")
    .update(executionFingerprint(p))
    .update(JSON.stringify(p.nodes.map((n) => n.position)))
    .digest("hex");
}
function graph(p: CanvasProject) {
  return { nodes: p.nodes, edges: p.edges, groups: canvasGroupsForProject(p.nodes, p.groups) };
}

export function registerCanvasTools(server: McpServer, user: AppUser, key: McpApiKey) {
  const uid = user.clerkUserId;
  function receipt(p: CanvasProject) {
    const id = p._id.toHexString();
    return {
      id,
      title: p.title,
      url: `${getAppUrl()}/app/canvas/${id}`,
      canvasSelection: selection(key, id),
      shared: p.clerkUserId !== uid || !!p.editorUserIds?.length,
    };
  }
  async function read(expected?: string) {
    const p = await readOwnedCanvas(uid, target());
    if (!p) throw Error("Canvas unavailable");
    if (expected && graphRevision(p) !== expected) throw Error("Canvas changed. Call canvas_read again.");
    return p;
  }
  async function save(p: CanvasProject, next: CanvasAgentGraph) {
    const before = graph(p);
    assertNoNewDirectors(p.nodes, next.nodes);
    const delta = graphDelta(before, next);
    if (!delta.nodes.length && !delta.edges.length && !delta.groups.length && !delta.edgeOrder)
      return { changed: false };
    const turnId = new ObjectId().toHexString();
    const result = await commitGraphEdit(uid, target(), { delta, turnId, scdlBase: encodeScdl(before) });
    if (!result?.applied) throw Error("Canvas changed. Call canvas_read again.");
    await notifyGraphSaved(target());
    return { changed: true, undoId: turnId, revision: graphRevision(result.project) };
  }
  server.registerTool(
    "list_canvases",
    {
      description:
        "Start here. Ask the user to choose an existing canvas or create one. Never select by default.",
      inputSchema: { offset: z.number().int().nonnegative().optional() },
    },
    wrapTool(user, key, "list_canvases", async ({ offset }) => choices(uid, offset)),
  );
  server.registerTool(
    "select_canvas",
    {
      description:
        "Select only the canvas explicitly chosen by the user. Subsequent outputs are visible to its collaborators.",
      inputSchema: { id },
    },
    wrapTool(user, key, "select_canvas", async ({ id }) => {
      const p = await readOwnedCanvas(uid, id);
      if (!p) throw Error("Canvas unavailable");
      return receipt(p);
    }),
  );
  server.registerTool(
    "create_canvas",
    {
      description: "Create and select a new canvas after the user supplies a title.",
      inputSchema: { title: z.string().trim().min(1).max(120) },
    },
    wrapTool(user, key, "create_canvas", async ({ title }) => {
      signingSecret();
      return receipt(await createCanvasProject(uid, { title }));
    }),
  );
  server.registerTool(
    "canvas_read",
    {
      description: "Read graph, revision, job status, generated text and output URLs. Optional SCDL export.",
      inputSchema: { ...selectionField, scdl: z.boolean().optional(), portable: z.boolean().optional() },
    },
    wrapTool(user, key, "canvas_read", async ({ scdl, portable }) => {
      const p = await read();
      return {
        project: serializeCanvasProject(p, uid),
        revision: graphRevision(p),
        workflow: portable ? portableWorkflow(graph(p)) : undefined,
        xml: scdl ? encodeScdl(graph(p)) : undefined,
      };
    }),
  );
  server.registerTool(
    "canvas_operations",
    {
      description:
        "List graph operations or pass an operation name to get its exact input schema for canvas_edit.",
      inputSchema: { name: name.optional() },
    },
    wrapTool(user, key, "canvas_operations", async ({ name }) => operations(name)),
  );
  server.registerTool(
    "canvas_catalog",
    {
      description: "Available Canvas models, ports, settings and pricing.",
      inputSchema: { modelId: z.string().optional() },
    },
    wrapTool(user, key, "canvas_catalog", async ({ modelId }) =>
      (await getCanvasModelCatalog()).filter((m) => !modelId || m.id === modelId),
    ),
  );
  server.registerTool(
    "canvas_library",
    {
      description: "List available character, outfit, product and generated assets for add_media_node.",
      inputSchema: {},
    },
    wrapTool(user, key, "canvas_library", async () => listCanvasLibraryAssets(uid)),
  );
  server.registerTool(
    "canvas_edit",
    {
      description:
        "Apply a validated batch atomically. Discover commands via canvas_operations. No job submission. Confirm deletions first.",
      inputSchema: {
        ...selectionField,
        revision,
        steps: z
          .array(z.object({ name, input: z.record(z.string(), z.unknown()) }))
          .min(1)
          .max(40),
      },
    },
    wrapTool(user, key, "canvas_edit", async ({ revision, steps }) => {
      const p = await read(revision);
      const [catalog, library] = await Promise.all([getCanvasModelCatalog(), listCanvasLibraryAssets(uid)]);
      const g = createWorkingGraph({
        ...graph(p),
        catalog,
        assets: [...library.characters, ...library.outfits, ...library.products, ...library.recentOutputs],
        characters: library.characterOptions,
      });
      const results = [];
      for (const step of steps) results.push(await applyOperation(g, step.name, step.input));
      return { ...(await save(p, g)), results };
    }),
  );
  server.registerTool(
    "canvas_undo",
    {
      description: "Undo your latest graph edit using its undoId.",
      inputSchema: { ...selectionField, undoId: id },
    },
    wrapTool(user, key, "canvas_undo", async ({ undoId }) => {
      const result = await commitGraphEdit(uid, target(), { undoId });
      if (!result?.applied) throw Error("Cannot safely undo this edit");
      await notifyGraphSaved(target());
      return { revision: graphRevision(result.project) };
    }),
  );
  server.registerTool(
    "canvas_workflows",
    { description: "List saved personal workflow names and versions.", inputSchema: {} },
    wrapTool(user, key, "canvas_workflows", async () => listPersonalWorkflows()),
  );
  server.registerTool(
    "canvas_save_workflow",
    {
      description: "Save the graph or group as a versioned personal workflow.",
      inputSchema: { ...selectionField, revision, name, groupId: z.string().optional() },
    },
    wrapTool(user, key, "canvas_save_workflow", async ({ revision, name, groupId }) => ({
      version: await savePersonalWorkflow(
        name,
        encodeScdl(captureWorkflow(graph(await read(revision)), groupId)),
      ),
    })),
  );
  server.registerTool(
    "canvas_apply_workflow",
    {
      description:
        "Append a saved workflow by name/version or portable JSON file, optionally using CSV variable bindings.",
      inputSchema: {
        ...selectionField,
        revision,
        name: name.optional(),
        version: z.number().int().positive().optional(),
        file: z.string().max(250000).optional(),
        csv: z.string().max(250000).optional(),
      },
    },
    wrapTool(user, key, "canvas_apply_workflow", async ({ revision, name, version, file, csv }) => {
      const p = await read(revision);
      if (file ? name || version : !name || !version)
        throw Error("Supply either a portable workflow JSON file or name and version");
      const template = file ? importWorkflow(file) : decodeScdl(await loadPersonalWorkflow(name!, version!));
      return save(p, expandWorkflow(graph(p), template, csv ?? "", await getCanvasModelCatalog()));
    }),
  );
  server.registerTool(
    "canvas_request_run",
    {
      description:
        "Quote a node, selected nodes with optional upstream dependencies, or all. Rerun regenerates the entire quoted scope. User must confirm on Canvas before execution. Poll canvas_read.",
      inputSchema: {
        ...selectionField,
        revision,
        scope: z.enum(["nodes", "upstream", "all"]),
        nodeIds: z.array(z.string()).max(200).optional(),
        mode: z.enum(["run", "rerun"]),
      },
    },
    wrapTool(user, key, "canvas_request_run", async ({ revision, scope, nodeIds, mode }) => {
      const p = await read(revision);
      if (
        scope !== "all" &&
        (!nodeIds?.length || nodeIds.some((id) => !p.nodes.some((n) => n.id === id && n.type === "model")))
      )
        throw Error("Select model nodes");
      const ids =
        scope === "nodes"
          ? nodeIds!
          : computeExecutionWaves(p.nodes, p.edges, scope === "all" ? undefined : nodeIds).flat();
      if (!ids.length || ids.length > 200) throw Error("Choose 1–200 executable nodes");
      const intent = requestExecution(createWorkingGraph({ ...graph(p), assets: [], catalog: [] }), {
        nodeIds: ids,
        mode,
      });
      if (intent.error) throw Error(intent.error);
      const quote = await quoteCanvasAgentExecution(uid, target(), { nodeIds: ids, mode });
      if (quote.fingerprint !== executionFingerprint(p)) throw Error("Canvas changed; request a new quote");
      if (quote.blockers.length || !quote.nodes.some((n) => n.willRun))
        return { quote: serializeCanvasQuote(quote), submitted: false };
      const messageId = new ObjectId();
      await (
        await canvasAgentMessagesCollection()
      ).insertOne({
        _id: messageId,
        clerkUserId: uid,
        canvasId: p._id,
        role: "assistant",
        text: "MCP · Review the selected nodes and price before running.",
        language: "en",
        executionQuote: quote,
        createdAt: new Date(),
      });
      return {
        quote: serializeCanvasQuote(quote),
        submitted: false,
        messageId: String(messageId),
        url: `${getAppUrl()}/app/canvas/${target()}`,
        instruction:
          "Open or reload Canvas, review and confirm in the default assistant conversation. Then poll canvas_read. Do not resubmit.",
      };
    }),
  );
  server.registerTool(
    "canvas_stop",
    {
      description: "Stop a flow after user confirmation.",
      inputSchema: { ...selectionField, flowRunId: z.string().regex(/^[a-zA-Z0-9-]{1,80}$/) },
    },
    wrapTool(user, key, "canvas_stop", async ({ flowRunId }) => {
      const { stopCanvasFlowAction } = await import("@/presentation/actions/canvas");
      return stopCanvasFlowAction(target(), flowRunId);
    }),
  );
  server.registerTool(
    "canvas_sync",
    {
      description: "Retry attaching a previous result by callId. Never re-runs generation.",
      inputSchema: { ...selectionField, callId: id },
    },
    wrapTool(user, key, "canvas_sync", async ({ callId }) =>
      retryOutput(uid, target(), new ObjectId(callId)),
    ),
  );
}
