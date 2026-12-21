// eslint-disable-next-line @typescript-eslint/no-restricted-imports
import assert from "node:assert/strict";
// eslint-disable-next-line @typescript-eslint/no-restricted-imports
import test from "node:test";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { ReactFlowProvider } from "@xyflow/react";
import type { CanvasNode } from "@/model/canvas";
import { CanvasAgentNavigationProvider } from "./canvas-agent-navigation";
import { CanvasAgentStatusContext } from './canvas-agent-status-context';
import { CanvasAgentResult } from './canvas-agent-result';
import { CanvasAgentMessage } from "./canvas-agent-message";
import { canvasAgentCopy } from "./canvas-agent-copy";

Object.assign(globalThis, { React });
const nodes: CanvasNode[] = (["text", "image", "video", "audio"] as const).map(kind => ({
  id: kind, type: "model", position: { x: 0, y: 0 },
  data: { label: `My ${kind}`, outputKind: kind, outputUrl: `/${kind}`, text: "Current result",
    status: kind === "video" ? "failed" : kind === "audio" ? "running" : "completed", lastError: "Try later" },
}));
const props = { copy: canvasAgentCopy(false), isZh: false, nodes, role: "assistant" as const };

test('reserved assistant results hide old errors, progress and rerun', () => {
  for (const status of ['attention', 'waiting'] as const) {
    const html = renderToStaticMarkup(<CanvasAgentStatusContext.Provider value={new Map([['video', status]])}>
      <CanvasAgentResult node={nodes[2]} isZh onRerun={() => assert.fail()} />
    </CanvasAgentStatusContext.Provider>);
    assert.match(html, status === 'attention' ? /需要處理上游/ : /等待上游/);
    assert.doesNotMatch(html, /Try later|失敗|重新執行|<progress/);
  }
});

test("live previews deduplicate targets and preserve the supplied run control", () => {
  const html = renderToStaticMarkup(<CanvasAgentMessage {...props} actions={<button>Pin</button>}
    ops={[{ kind: "mark_stale", nodeIds: [...nodes.map(n => n.id), "image", "gone"] }]}
    runAction={<button>Review run</button>} />);
  for (const pattern of [/Current result/, /<video/, /<audio/, /src="\/image"/, /Try later/, /<progress/, /Pin/, /Review run/]) assert.match(html, pattern);
  assert.equal(html.match(/Expand preview/g)?.length, 4);
});

test('chat links exact node IDs in inline code and plain text without matching longer IDs', () => {
  const id = 'model-910e190c';
  const targets = [{ ...nodes[0], id, data: {} }, { ...nodes[1], data: { label: id } }];
  for (const role of ['assistant', 'user'] as const) {
    const html = renderToStaticMarkup(<ReactFlowProvider><CanvasAgentNavigationProvider>
      <CanvasAgentMessage {...props} nodes={targets} role={role}
        text={`節點 \`${id}\`，${id}。${id}-other old-${id} model-deleted`} />
    </CanvasAgentNavigationProvider></ReactFlowProvider>);
    assert.equal(html.match(/<button[^>]*title="model-910e190c"[^>]*>model-910e190c<\/button>/g)?.length, 2);
    assert.doesNotMatch(html, /title="image"|title="model-deleted"/);
  }
});

test("navigation bridge links names and references and skips removed targets", () => {
  const html = renderToStaticMarkup(<ReactFlowProvider><CanvasAgentNavigationProvider>
    <CanvasAgentMessage {...props} text="**My image** and [node:video]" ops={[{ kind: "move_node", nodeId: "image", position: { x: 2, y: 4 } }]} />
  </CanvasAgentNavigationProvider></ReactFlowProvider>);
  assert.match(html, /title="image"[^>]*>My image/);
  assert.match(html, /<button[^>]*><span title="\[node:video\]"/);
  assert.match(html, /Show all affected/);
});

test("committed changes summarize saved operations even when targets no longer exist", () => {
  const html = renderToStaticMarkup(<CanvasAgentMessage {...props} nodes={[]} ops={[
    { kind: "remove_node", nodeId: "gone" }, { kind: "remove_node", nodeId: "other" },
    { kind: "remove_edge", edgeId: "link" },
  ]} onUndo={() => assert.fail()} />);
  assert.match(html, /Nodes removed · 2/);
  assert.match(html, /Links removed · 1/);
  assert.doesNotMatch(html, /Rollback/);
});

test("eligible changes show a localized rollback inside the card", () => {
  const html = renderToStaticMarkup(<CanvasAgentMessage {...props} isZh copy={canvasAgentCopy(true)} canUndo
    ops={[{ kind: "remove_group", groupId: "gone" }]} onUndo={() => assert.fail()} />);
  assert.match(html.replace(/\n/g, ""), /<section.*已套用變更.*回復變更.*移除群組 · 1.*<\/section>/);
});

test("undone edits hide previews and run controls", () => {
  const html = renderToStaticMarkup(<CanvasAgentMessage {...props} undone ops={[{ kind: "mark_stale", nodeIds: ["image"] }]} runAction={<button>Review run</button>} />);
  assert.doesNotMatch(html, /Expand preview|Review run/);
});
