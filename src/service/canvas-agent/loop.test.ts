import { describe, it } from "node:test";
import assert from "node:assert/strict";
import type { ToolSet } from "ai";
import { STATIC_CANVAS_MODELS } from "@/service/canvas/catalog/model-catalog";
import {
  CANVAS_AGENT_HISTORY_LIMIT,
  type CanvasAgentGenerate,
  runCanvasAgentTurn,
} from "@/service/canvas-agent/loop";

type Call = Parameters<CanvasAgentGenerate>[0];
const note = (c: Call) => JSON.stringify(c.messages.at(-1)?.content);

// Calls a tool's execute directly, the same way the AI SDK loop would.
async function call(tools: ToolSet | undefined, name: string, input: unknown) {
  const t = tools?.[name];
  assert.ok(t?.execute, `tool ${name} missing`);
  return (await t.execute(input as never, { toolCallId: name, messages: [] } as never)) as {
    nodeId?: string;
  };
}

const base = {
  language: "en" as const,
  nodes: [],
  edges: [],
  catalog: STATIC_CANVAS_MODELS,
  assets: [],
};

describe("runCanvasAgentTurn", () => {
  it('keeps batch labels on replay and names implicit prompts and generic nodes', async () => {
    const res = await runCanvasAgentTurn({ ...base, message: 'Fox poster', history: [], generate: async ({tools}) => {
      const input = (tools!.batch_add_nodes!.inputSchema as import('zod').ZodType).parse({ nodes: [
        { label: '  Forest\nhero  ', modelId: 'openrouter:bytedance-seed/seedream-5-0-pro', promptText: 'Red fox at dawn' },
        { label: 'Prompt', text: 'Winter headline' },
      ] });
      await call(tools, 'batch_add_nodes', input);
      return { text: 'Done', endedOnToolCalls: false };
    }});
    const labels = res.nodes.map(n => n.data.label);
    assert.equal(labels[0], 'Forest hero');
    assert.match(labels[1]!, /Forest hero|Red fox/);
    assert.match(labels[2]!, /Winter headline/);
    assert.deepEqual(res.ops.flatMap(op => op.kind === 'add_node' ? [op.node.data.label] : []), labels);
  });

  it('names scene writers and outputs distinctly using the story beat', async () => {
    const res = await runCanvasAgentTurn({ ...base, message: 'Create sunrise', history: [], generate: async ({tools}) => {
      await call(tools, 'create_scene', { title: 'Sunrise', imagePrompt: 'Golden sky', videoPrompt: 'Pan right' });
      return { text: 'Done', endedOnToolCalls: false };
    }});
    const labels = res.nodes.map(n => n.data.label);
    assert.equal(new Set(labels).size, 4);
    for (const label of labels) assert.match(label!, /Sunrise/);
  });

  for (const repair of [false, true]) it(`discards the whole draft on a ${repair ? 'repair' : 'first-pass'} question`, async () => {
    let calls = 0;
    const res = await runCanvasAgentTurn({ ...base, planFirst: repair, message: 'Make a campaign', history: [], generate: async ({tools}) => {
      if (++calls === 1) {
        await call(tools, 'add_model_node', { modelId: 'openrouter:bytedance-seed/seedream-5-0-pro' });
        await call(tools, 'update_project_memory', { character: 'Jim' });
        if (repair) return { text: 'Built', endedOnToolCalls: false };
      }
      await call(tools, 'ask_user', { question: 'Which audience?', options: ['Families', 'Teens'] });
      return { text: 'Already built!', endedOnToolCalls: true };
    }});
    assert.equal(calls, repair ? 2 : 1);
    assert.deepEqual(res.ops, []);
    assert.deepEqual(res.nodes, []);
    assert.equal(res.memory, undefined);
    assert.equal(res.reply, 'Which audience?');
  });
  it('registers native production tools and resumes personal checkpoints outside chat history', async () => {
    const first = await runCanvasAgentTurn({ ...base, message: 'Remember Jim and plan a reel', history: [], generate: async ({tools}) => {
      for (const key of ['detach_director','create_scene','duplicate_scene','validate_workflow','estimate_workflow_cost','inspect_output']) assert.ok(tools?.[key], key);
      await call(tools,'update_project_memory',{character:'Jim',language:'yue'});
      await call(tools,'save_creative_plan',{goal:'reel',scenes:[{id:'intro',visualDescription:'Paper cutout',durationSec:8}]});
      return {text:'Planned',endedOnToolCalls:false};
    }});
    assert.deepEqual(first.ops, []);
    assert.equal(first.memory?.character,'Jim');
    const next = await runCanvasAgentTurn({...base,message:'forget Jim',history:[],memory:first.memory,plan:first.plan,generate:async ({tools,system,messages})=>{
      assert.doesNotMatch(system,/Paper cutout/);
      const context = JSON.stringify(messages.at(-1));
      assert.match(context,/Paper cutout/);
      assert.match(context,/\\"character\\":\\"Jim\\"/);
      await call(tools,'update_project_memory',{character:null});
      return {text:'Updated',endedOnToolCalls:false};
    }});
    assert.deepEqual(next.memory,{language:'yue'});
    assert.equal(first.memory?.character,'Jim');
    assert.equal(next.plan,undefined);
  });
  it('returns a confirmation request without running or editing the graph', async () => {
    const res=await runCanvasAgentTurn({...base,nodes:[{id:'image',type:'model',position:{x:0,y:0},data:{modelId:'openrouter:bytedance-seed/seedream-5-0-pro',prompt:'A fox'}}],message:'run image',history:[],generate:async({tools})=>{
      await call(tools,'request_execution',{nodeIds:['image'],mode:'run'});
      return {text:'Please review and confirm.',endedOnToolCalls:false};
    }});
    assert.deepEqual(res.executionRequest,{nodeIds:['image'],mode:'run'});
    assert.deepEqual(res.ops,[]);
    assert.equal(res.nodes[0].data.status,undefined);
  });

  it("returns the reply, ops, and final graph", async () => {
    const generate: CanvasAgentGenerate = async ({ tools }) => {
      const p = await call(tools, "add_prompt_node", { text: "a fox" });
      const m = await call(tools, "add_model_node", {
        modelId: "openrouter:bytedance-seed/seedream-5-0-pro",
      });
      await call(tools, "connect", { sourceId: p.nodeId, targetId: m.nodeId, targetPort: "prompt" });
      return { text: "Built a fox image. Press Run.", endedOnToolCalls: false };
    };
    const res = await runCanvasAgentTurn({ ...base, message: "fox image", history: [], generate });
    assert.equal(res.reply, "Built a fox image. Press Run.");
    assert.match(res.nodes[1]!.data.label!, /fox/);
    assert.deepEqual(res.ops.map((o) => o.kind), ["add_node", "add_node", "add_edge"]);
    assert.equal(res.nodes.length, 2);
    assert.equal(res.edges.length, 1);
  });

  it("sends the latest history plus the new message last", async () => {
    const calls: Call[] = [];
    const history = Array.from({ length: 30 }, (_, i) => ({
      role: (i % 2 === 0 ? "user" : "assistant") as "user" | "assistant",
      text: `m${i}`,
    }));
    await runCanvasAgentTurn({
      ...base,
      message: "now",
      history,
      generate: async (c) => {
        calls.push(c);
        return { text: "ok", endedOnToolCalls: false };
      },
    });
    const msgs = calls[0]!.messages;
    assert.equal(msgs.length, CANVAS_AGENT_HISTORY_LIMIT + 1);
    const last = msgs.at(-1)?.content as { text: string }[];
    assert.equal(last[0]?.text, "now");
    // The canvas snapshot rides on the new message so the system prompt stays cacheable.
    assert.match(last[1]!.text, /# Current canvas/);
    assert.doesNotMatch(calls[0]!.system, /# Current canvas\n/);
    assert.equal(msgs[0]?.content, "m10");
  });

  it("shows an attached image to the model and lists it as an asset", async () => {
    const url = "https://abc.public.blob.vercel-storage.com/canvas/uploads/user_1/a.png";
    const res = await runCanvasAgentTurn({
      ...base,
      message: "use this",
      imageUrls: [url],
      history: [],
      assets: [
        {
          id: "old",
          source: "product",
          name: "Bottle",
          mediaKind: "image",
          url: "https://blob.vercel-storage.com/canvas/uploads/user_1/old.png",
          createdAt: "2020-01-01T00:00:00.000Z",
        },
      ],
      generate: async ({ messages, tools }) => {
        const listed = (await call(tools, "list_assets", {})) as unknown as {
          assets?: { id: string }[];
        };
        assert.equal(listed.assets?.[0]?.id, "chat-image-1");
        assert.equal(listed.assets?.[1]?.id, "old");
        const content = messages.at(-1)?.content;
        assert.ok(Array.isArray(content));
        assert.equal(content[1]?.type, "image");
        await call(tools, "add_media_node", { assetId: "chat-image-1" });
        return { text: "Placed the photo.", endedOnToolCalls: false };
      },
    });
    assert.equal(res.reply, "Placed the photo.");
    assert.equal(res.nodes.find((node) => node.type === "media")?.data.mediaUrl, url);
  });

  it("makes one grace call without tools when the loop ends on tool calls", async () => {
    const calls: Call[] = [];
    const res = await runCanvasAgentTurn({
      ...base,
      message: "build",
      history: [],
      generate: async (c) => {
        calls.push(c);
        return calls.length === 1
          ? { text: "", endedOnToolCalls: true }
          : { text: "Summary.", endedOnToolCalls: false };
      },
    });
    assert.equal(calls.length, 2);
    assert.equal(calls[1]!.maxSteps, 1);
    assert.equal(calls[1]!.system, calls[0]!.system);
    assert.deepEqual(Object.keys(calls[1]!.tools!), Object.keys(calls[0]!.tools!));
    assert.match(note(calls[1]!), /no more tool calls/);
    assert.doesNotMatch(note(calls[1]!), /Models you may use/);
    assert.equal(res.reply, "Summary.");
  });

  it("uses the forced final-step reply without another summary call", async () => {
    let count = 0;
    const res = await runCanvasAgentTurn({ ...base, message: "build", history: [], generate: async () => {
      count++;
      return { text: "Built half; reply continue.", endedOnToolCalls: true };
    } });
    assert.equal(count, 1);
    assert.equal(res.reply, "Built half; reply continue.");
  });

  it("stops on ask_user and returns the question without a summary call", async () => {
    let count = 0;
    const res = await runCanvasAgentTurn({
      ...base,
      message: "make product shots",
      history: [],
      generate: async ({ tools }) => {
        count += 1;
        await call(tools, "ask_user", {
          question: "Which product?",
          options: ["Bottle", "Mug"],
          allowMultiple: true,
        });
        return { text: "", endedOnToolCalls: true };
      },
    });
    assert.equal(count, 1);
    assert.equal(res.reply, "Which product?");
    assert.deepEqual(res.question?.options.map((o) => o.label), ["Bottle", "Mug"]);
    assert.equal(res.question?.allowMultiple, true);
    assert.equal(res.question?.allowOther, true);
  });

  it("repairs unwired new nodes in the same conversation and keeps the repair reply", async () => {
    const calls: Call[] = [];
    const nodes = ["a", "b"].map((name) => ({
      id: `media-${name}`,
      type: "media" as const,
      position: { x: 0, y: 0 },
      data: { label: name, mediaKind: "image" as const, mediaUrl: `https://x/${name}.png` },
    }));
    let editId: string | undefined;
    const res = await runCanvasAgentTurn({
      ...base,
      nodes,
      message: "edit b",
      history: [],
      generate: async (c) => {
        calls.push(c);
        if (calls.length === 1) {
          editId = (await call(c.tools, "add_model_node", { modelId: "openrouter:krea/k3-edit", promptText: "red" })).nodeId;
          return { text: "Done.", endedOnToolCalls: false };
        }
        if (calls.length === 2) {
          await call(c.tools, "connect", { sourceId: "media-b", targetId: editId, targetPort: "refImages" });
          return { text: "Fixed.", endedOnToolCalls: false };
        }
        return { text: "Ready to run.", endedOnToolCalls: false };
      },
    });
    assert.equal(calls.length, 2);
    assert.equal(calls[1]!.system, calls[0]!.system);
    assert.equal(calls[1]!.messages.length, calls[0]!.messages.length + 1);
    assert.match(note(calls[1]!), /Gaps to fix/);
    assert.match(note(calls[1]!), /media-a .*media-b/);
    assert.equal(res.reply, "Fixed.");
    assert.ok(res.edges.some((e) => e.source === "media-b" && e.target === editId));
  });

  it("names inputs that are still missing when nothing can feed them", async () => {
    const calls: Call[] = [];
    await runCanvasAgentTurn({
      ...base,
      message: "edit my photo",
      history: [],
      generate: async (c) => {
        calls.push(c);
        if (calls.length === 1) {
          await call(c.tools, "add_model_node", { modelId: "openrouter:krea/k3-edit", promptText: "red" });
        }
        return { text: "ok", endedOnToolCalls: false };
      },
    });
    assert.equal(calls.length, 2);
    assert.match(note(calls[1]!), /No node on the canvas can feed it/);
  });

  it('reports unfinished wiring even when the summary wrongly claims completion', async () => {
    let step = 0;
    const result = await runCanvasAgentTurn({...base,message:'edit',history:[],generate:async ({tools})=>{
      if (!step++) await call(tools,'add_model_node',{modelId:'openrouter:krea/k3-edit',promptText:'red'});
      return {text:'Generated!',endedOnToolCalls:false};
    }});
    assert.match(result.reply,/refImages/);
    assert.doesNotMatch(result.reply,/Generated!/);
  });

  it("skips the grace call when the first call answered", async () => {
    let count = 0;
    await runCanvasAgentTurn({
      ...base,
      message: "hi",
      history: [],
      generate: async () => {
        count += 1;
        return { text: "Hello", endedOnToolCalls: false };
      },
    });
    assert.equal(count, 1);
  });

  it("warns in the summary prompt when step limit hit after deleting nodes without adding replacements", async () => {
    const calls: Call[] = [];
    await runCanvasAgentTurn({
      ...base,
      nodes: [
        { id: "exp-1-frame-1", type: "model", position: { x: 0, y: 0 }, data: { modelId: "google:gemini-nano-banana-2.1" } },
      ],
      message: "update the explainer script",
      history: [],
      generate: async (c) => {
        calls.push(c);
        if (calls.length === 1) {
          await call(c.tools, "delete_node", { nodeId: "exp-1-frame-1" });
          return { text: "", endedOnToolCalls: true };
        }
        return { text: "Removed old nodes; reply continue to add the new explainer.", endedOnToolCalls: false };
      },
    });
    assert.equal(calls.length, 2);
    assert.match(note(calls[1]!), /Step limit reached/);
    assert.doesNotMatch(note(calls[1]!), /The new nodes are wired and ready/);
  });
});
