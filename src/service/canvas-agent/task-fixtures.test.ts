import assert from 'node:assert/strict';
import { it } from 'node:test';
import { runCanvasAgentTurn, type CanvasAgentGenerate } from './loop';
import { findCanvasAgentGaps } from './gaps';
import { createWorkingGraph } from './working-graph';
import { CANVAS_AGENT_TOOL_HANDLERS as H } from './tools';
import { STATIC_CANVAS_MODELS as catalog } from '@/service/canvas/catalog/model-catalog';
import type { CanvasNode } from '@/model/canvas';
const position = { x: 0, y: 0 };
const base = { nodes: [], edges: [], catalog, assets: [], language: 'en' as const };
const model = (id: string, modelId: string, prompt = ''): CanvasNode => ({ id, type: 'model', position, data: { modelId, prompt } });
const edge = (id: string, source: string, target: string, targetHandle: string) => ({ id, source, sourceHandle: 'output', target, targetHandle });

it('Why did my render fail? Read the entire prompt before suggesting a fix.', async () => {
  const prompt = 'Rain on glass. '.repeat(100);
  const node = model('shot', 'openrouter:krea/k3-edit', prompt);
  Object.assign(node.data, { status: 'failed', lastJobId: 'private-job-id', lastError: '503 upstream timeout at https://private.example/?token=SECRET', toolParams: { planError: 'Authorization: Bearer SECRET' } });
  await runCanvasAgentTurn({ ...base, nodes: [node], message: 'Why did my render fail? Check the whole prompt without editing it.', history: [], generate: async ({ system, tools }) => {
    assert.doesNotMatch(system, /SECRET|private-job-id|private\.example/);
    const detail = await tools!.get_node_detail!.execute!({ nodeId: 'shot' } as never, { toolCallId: 'detail', messages: [] } as never);
    assert.match(JSON.stringify(detail), /timeout/i);
    assert.match(JSON.stringify(detail), /retry/i);
    assert.ok(JSON.stringify(detail).includes(prompt));
    return { text: 'The provider timed out.', endedOnToolCalls: false };
  }});
});

it('Remove my footage: validate disconnected edit and downstream, not unrelated nodes', () => {
  const g = createWorkingGraph({ ...base, nodes: [{ id: 'video', type: 'media', data: { mediaKind: 'video' }, position }, model('trim', 'ffmpeg:trim-speed'), model('mux', 'ffmpeg:audio-mux'), model('untouched', 'ffmpeg:audio-mux')], edges: [edge('a', 'video', 'trim', 'video'), edge('b', 'trim', 'mux', 'video')] });
  H.delete_node(g, { nodeId: 'video' });
  assert.deepEqual(findCanvasAgentGaps(g).map(gap => gap.nodeId), ['trim', 'mux']);
});

it('Disconnect my only source: report the empty input without silently reconnecting it', async () => {
  const res = await runCanvasAgentTurn({ ...base, nodes: [{ id: 'footage', type: 'media', data: { mediaKind: 'video' }, position }, model('trim', 'ffmpeg:trim-speed')], edges: [edge('wire', 'footage', 'trim', 'video')], message: 'Disconnect the source from the trim node.', history: [], generate: async ({ tools, system }) => {
    if (tools && !system.includes('Gaps to fix')) await tools.disconnect!.execute!({edgeId:'wire'} as never, {toolCallId:'d', messages:[]} as never);
    return { text: 'The trim needs a new source.', endedOnToolCalls: false };
  }});
  assert.equal(res.edges.length, 0);
});

it('Clear the voice script: a blank wired prompt must not count as a runnable input', () => {
  const g = createWorkingGraph({ ...base, nodes: [{ id: 'script', type: 'prompt', position, data: { text: 'Hello' } }, model('voice', 'scro:tts', 'old inline fallback')], edges: [edge('wire', 'script', 'voice', 'prompt')] });
  H.update_node(g, { nodeId: 'script', text: '' });
  assert.deepEqual(findCanvasAgentGaps(g).map(g => [g.nodeId, g.port]), [['voice', 'prompt']]);
});

it('Change the narration template: identify the unbound variable on the downstream voice', () => {
  const g = createWorkingGraph({ ...base, nodes: [{ id: 'script', type: 'prompt', position, data: { text: 'Hello' } }, model('voice', 'scro:tts')], edges: [edge('wire', 'script', 'voice', 'prompt')] });
  H.update_node(g, {nodeId: 'script', text: 'Hello {{speaker}}'});
  assert.ok(findCanvasAgentGaps(g).some(gap => gap.port === '{{speaker}}'));
});

it('Explain which director planning stage is active without disclosing private stage text', async () => {
  const node = model('dir', 'scro:explainer', 'sailing');
  node.data.toolParams = { plannerMode: true, planStatus: 'planning', planStage: 'locks' };
  const g = createWorkingGraph({...base, nodes:[node]});
  assert.match(JSON.stringify(H.get_canvas(g)), /planning:locks/);
  assert.match(JSON.stringify(H.get_canvas(g)), /wait/i);
  g.nodes[0]!.data.toolParams!.planStage = 'internal:SECRET';
  assert.doesNotMatch(JSON.stringify(H.get_canvas(g)), /SECRET/);
});

it('Build 24 prompt cards in order; continue the remaining four on the next turn', async () => {
  const task = 'Build 24 numbered prompt cards in order.';
  const generate: CanvasAgentGenerate = async ({tools, messages, maxSteps}) => {
    if (!tools || maxSteps === 1) return { text: 'First twenty created.', endedOnToolCalls: false };
    const resume = JSON.stringify(messages.at(-1)?.content).startsWith('[{"type":"text","text":"continue"}');
    if (resume) assert.match(JSON.stringify(messages), /Cards 21–24/);
    const execute = async (name: string, input: unknown) => tools[name]!.execute!(input as never, {toolCallId:name, messages:[]} as never);
    await execute('batch_add_nodes', { nodes: Array.from({length: resume ? 4 : 20}, (_, i) => ({text: `Card ${i + (resume ? 21 : 1)}`})) });
    if (!resume) await execute('save_remaining_work', { remaining: ['Cards 21–24'] });
    return {text: resume ? 'Finished.' : 'First twenty created.', endedOnToolCalls: !resume};
  };
  const first = await runCanvasAgentTurn({...base, history: [], message: task, generate});
  assert.equal(first.nodes.length, 20);
  assert.match(first.reply, /Cards 21–24/);
  const second = await runCanvasAgentTurn({...base, nodes:first.nodes, history:[{role:'user', text:task},{role:'assistant', text:first.reply}], message:'continue', generate});
  assert.equal(new Set(second.nodes.map(n => n.data.text)).size, 24);
});
