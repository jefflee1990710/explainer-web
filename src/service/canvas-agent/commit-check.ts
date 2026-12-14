import type { CanvasAgentGraph, CanvasGraphDelta } from '@/model/canvas-agent';
import { graphDelta, reconcileGraph } from './reconcile';

// A saved edit must be idempotent, including edge order. Ignore untouched collaborator fields.
export function matchesCommittedEdit(saved: CanvasAgentGraph, intended: CanvasGraphDelta) {
  // Shared canvases strip execution receipts from editor writes. Compare editable inputs only.
  function editable<T extends CanvasAgentGraph['nodes'][number] | undefined>(node: T) {
    if (!node) return undefined;
    const data = {...node.data};
    for (const field of ['status','lastJobId','lastCostUsd','lastError','outputClearedAt'] as const) delete data[field];
    return {...node, data};
  }
  const normalized = {...saved, nodes: saved.nodes.map(n => editable(n)!)};
  const changes = intended.nodes.map(c => ({id:c.id,before:editable(c.before),after:editable(c.after)}));
  const {graph} = reconcileGraph(normalized, {...intended,nodes:changes}, {preferIncoming:true});
  const pending = graphDelta(normalized, graph);
  // BSON serializes explicit undefined as null. Only compare fields requested by the edit.
  function matches(actual: unknown, expected: unknown): boolean {
    if (actual === expected || (expected === undefined && actual === null)) return true;
    if (!actual || !expected || typeof actual !== 'object' || typeof expected !== 'object') return false;
    if (Array.isArray(expected) && (!Array.isArray(actual) || actual.length !== expected.length)) return false;
    const keys = new Set([...Object.keys(actual), ...Object.keys(expected)]);
    return [...keys].every(key => matches(Reflect.get(actual,key), Reflect.get(expected,key)));
  }
  if (pending.edgeOrder || [...pending.nodes, ...pending.groups, ...pending.edges].some(c => !matches(c.before, c.after))) return false;
  const ids = new Set(saved.nodes.map(n => n.id));
  const edges = new Set(saved.edges.map(e => e.id));
  const groups = new Set(saved.groups?.map(g => g.id));
  return intended.nodes.every(n => ids.has(n.id) === Boolean(n.after)) &&
    intended.edges.every(e => edges.has(e.id) === Boolean(e.after)) &&
    intended.groups.every(g => groups.has(g.id) === Boolean(g.after));
}

export class IncompleteCanvasEdit extends Error {}
export const retryEdit = {
  en:'The canvas changed during this edit. No changes from this turn were saved. Refresh and retry.',
  'zh-Hant':'畫布在編輯期間有變動，本次修改未儲存。請重新整理後再試。',
  'zh-Hans':'画布在编辑期间有变动，本次修改未保存。请刷新后重试。',
  yue:'編輯期間畫布有變動，今次修改未儲存。請重新整理再試。',
  ja:'編集中にキャンバスが変更されました。今回の変更は保存されていません。再読み込みして再試行してください。',
  ko:'편집 중 캔버스가 변경되어 이번 편집은 저장되지 않았습니다. 새로고침 후 다시 시도하세요.',
};
