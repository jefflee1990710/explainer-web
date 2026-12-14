// Run from repo root: npx --no-install tsx scripts/benchmark-canvas-local.ts
import assert from 'node:assert/strict';
import type { CanvasAgentGraph } from '@/model/canvas-agent';
import { flowPatch } from '@/app/app/canvas/workspace/flow-patch';
import { savePair } from '@/app/app/canvas/workspace/save-pair';

function timing(run: () => void) {
  for (let i = 0; i < 50; i++) run();
  const times = Array.from({length: 300}, () => {
    const start = performance.now();
    run();
    return performance.now() - start;
  }).sort((a,b) => a-b);
  return { p50Ms: +times[149].toFixed(4), p95Ms: +times[284].toFixed(4) };
}

// Repeat the same 10% running snapshot and one-node move from a clean baseline.
for (const count of [30, 100, 300]) {
  const nodes: CanvasAgentGraph['nodes'] = Array.from({length: count}, (_, i) => ({
    id: `n${i}`, type: 'model', position: { x: i * 300, y: 0 }, data: { prompt: 'fixture', status: 'idle' },
  }));
  const edges = nodes.slice(1).map(({id},i) => ({ id:`e${i}`, source:nodes[i].id, target:id, sourceHandle:'output', targetHandle:'prompt' }));
  const before = { nodes, edges, groups: [] };
  const after = { ...before, nodes: nodes.map((node,i) => i === 0 ? {...node, position:{x:1,y:0}} : node) };
  const snapshot = nodes.map((node,i) => i % 10 === 9 ? {...node, data:{status:'running' as const}} : node);
  const poll = () => {
    const patch = flowPatch(snapshot);
    return {nodes: patch.nodes(nodes), edges: patch.edges(edges)};
  };
  const save = () => savePair(before, after);
  assert.equal(poll().nodes.filter(n => n.data.status === 'running').length, count / 10);
  assert.equal(poll().edges.filter(e => 'animated' in e && e.animated).length, count / 10);
  assert.equal(save()[1].nodes.length, 1);
  console.log(JSON.stringify({count, edges:edges.length, graphBytes:Buffer.byteLength(JSON.stringify(before)),
    pairBytes:Buffer.byteLength(JSON.stringify(save())), flowPatch:timing(poll), savePair:timing(save)}));
}
