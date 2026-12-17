import type { CanvasEdge, CanvasGroup, CanvasNode, CanvasNodeData } from '@/model/canvas';
import {
  canvasAspectRatioSchema,
  canvasEdgeSchema,
  canvasGroupColorSchema,
  canvasGroupKindSchema,
  canvasGroupSchema,
  canvasMediaKindSchema,
  canvasNodeSchema,
  canvasNodeTypeSchema,
  canvasOutputKindSchema,
  canvasResolutionSchema,
  videoPromptModeSchema,
} from '@/model/canvas';
import type { CanvasHistoryChange, CanvasRevisionFailure, CanvasRevisionView, HistoryValue } from '@/model/canvas-history';
import { SETTINGS_VAR_KEY } from '@/model/canvas-settings';
import { normalizeCanvasGroups } from '@/service/canvas/core/groups';
import { historySnapshot } from '@/service/canvas/history/diff';

type Bag = { [key: string]: HistoryValue };
export type HistorySnapshot = ReturnType<typeof historySnapshot>;
export type RestoredCanvasGraph = { title: string; nodes: CanvasNode[]; edges: CanvasEdge[]; groups: CanvasGroup[] };
export type RevisionStep = { version: number; changes?: CanvasHistoryChange[]; detailsTruncated?: boolean; projectionVersion?: number };
type GraphPurpose = 'preview' | 'restore';

function dropUnrecordedMetadata(snapshot: HistorySnapshot): void {
  for (const value of Object.values(asBag(snapshot.groups) ?? {})) {
    const group = asBag(value);
    if (group) { delete group.kind; delete group.collapsed; delete group.params; }
  }
  for (const value of Object.values(asBag(snapshot.nodes) ?? {})) {
    const params = asBag(asBag(asBag(value)?.data)?.toolParams);
    if (params) delete params.plannerMode;
  }
}

const TITLE_LIMIT = 120;
const MEDIA_FILE = /\.(mp4|webm|mov|m4v|mp3|wav|m4a|aac|ogg)(?:$|\?)/i;

function asBag(value: HistoryValue | undefined): Bag | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  return value;
}
function bagOrEmpty(value: HistoryValue | undefined): Bag | null {
  return value === undefined ? {} : asBag(value);
}
function text(value: HistoryValue | undefined): string | undefined {
  return typeof value === 'string' ? value : undefined;
}
function forbiddenKey(key: string): boolean {
  return key === '__proto__' || key === 'constructor' || key === 'prototype';
}

// Walk one diff backward. A missing parent while deleting is already the older state.
function rewindHistorySnapshot(snapshot: HistorySnapshot, changes: readonly CanvasHistoryChange[]): HistorySnapshot | null {
  const root = structuredClone(snapshot) as Bag;
  for (const change of [...changes].reverse()) {
    if (change.kind !== 'added' && !Object.prototype.hasOwnProperty.call(change, 'before')) return null;
    const value = change.kind === 'added' ? undefined : change.before;
    if (!change.path) return null;
    const parts = change.path.split('.');
    if (parts.some(forbiddenKey)) return null;
    let cursor: Bag = root;
    let blocked = false;
    for (let i = 0; i < parts.length - 1; i += 1) {
      const next = cursor[parts[i]];
      if (value === undefined && (next === undefined || next === null)) { blocked = true; break; }
      if (!next || typeof next !== 'object' || Array.isArray(next)) {
        if (value === undefined) { blocked = true; break; }
        const created: Bag = {};
        cursor[parts[i]] = created;
        cursor = created;
      } else cursor = next;
    }
    if (blocked) continue;
    const last = parts[parts.length - 1];
    if (value === undefined) delete cursor[last];
    else cursor[last] = value;
  }
  return root as HistorySnapshot;
}

// Replay every later revision backward onto today's safe snapshot.
export function reconstructHistorySnapshot(current: unknown, currentVersion: number, version: number, steps: readonly RevisionStep[]): { ok: true; snapshot: HistorySnapshot } | { ok: false; reason: CanvasRevisionFailure } {
  if (!Number.isSafeInteger(version) || version < 1 || !Number.isSafeInteger(currentVersion) || version > currentVersion) return { ok: false, reason: 'not_found' };
  const byVersion = new Map(steps.map((step) => [step.version, step]));
  let snapshot = historySnapshot(current);
  for (let cursor = currentVersion; cursor > version; cursor -= 1) {
    const step = byVersion.get(cursor);
    if (!step || !Array.isArray(step.changes)) return { ok: false, reason: 'gap' };
    if (step.detailsTruncated) return { ok: false, reason: 'truncated' };
    const next = rewindHistorySnapshot(snapshot, step.changes);
    if (!next) return { ok: false, reason: 'invalid' };
    snapshot = next;
    // Old diffs cannot establish values of fields they never captured.
    if (step.projectionVersion !== 2) dropUnrecordedMetadata(snapshot);
  }
  return { ok: true, snapshot };
}

function strings(value: HistoryValue | undefined, keys: readonly string[]): Partial<CanvasNodeData> {
  const source = asBag(value) ?? {};
  const data: Partial<CanvasNodeData> = {};
  for (const key of keys) {
    const item = text(source[key]);
    if (item !== undefined) Object.assign(data, { [key]: item });
  }
  return data;
}

// History keeps the editable projection only. Job receipts are intentionally absent.
export function graphFromHistorySnapshot(snapshot: HistorySnapshot, groups: readonly CanvasGroup[] | undefined, purpose: GraphPurpose = 'restore'): RestoredCanvasGraph | null {
  const titleText = text(snapshot.title)?.trim().slice(0, TITLE_LIMIT);
  const title = titleText || 'Untitled Canvas';
  const nodeBag = bagOrEmpty(snapshot.nodes);
  const edgeBag = bagOrEmpty(snapshot.edges);
  const groupBag = bagOrEmpty(snapshot.groups);
  if (!nodeBag || !edgeBag || !groupBag) return null;
  const nodes: CanvasNode[] = [];
  for (const [key, value] of Object.entries(nodeBag)) {
    const node = asBag(value);
    if (!node) return null;
    const id = text(node.id) || key;
    const type = canvasNodeTypeSchema.safeParse(node.type);
    const position = asBag(node.position) ?? {};
    const x = typeof position.x === 'number' && Number.isFinite(position.x) ? position.x : 0;
    const y = typeof position.y === 'number' && Number.isFinite(position.y) ? position.y : 0;
    const raw = asBag(node.data) ?? {};
    const data: CanvasNodeData = {
      ...strings(raw, ['label', 'fileName', 'characterId', 'text', 'modelId', 'presetId', 'prompt', 'negativePrompt', 'outputUrl']),
    };
    const mediaKind = canvasMediaKindSchema.safeParse(raw.mediaKind);
    const outputKind = canvasOutputKindSchema.safeParse(raw.outputKind);
    const aspectRatio = canvasAspectRatioSchema.safeParse(raw.aspectRatio);
    const resolution = canvasResolutionSchema.safeParse(raw.resolution);
    if (mediaKind.success) data.mediaKind = mediaKind.data;
    if (typeof raw.mediaUrl === 'string') data.mediaUrl = raw.mediaUrl;
    if (outputKind.success) data.outputKind = outputKind.data;
    if (aspectRatio.success) data.aspectRatio = aspectRatio.data;
    if (resolution.success) data.resolution = resolution.data;
    const mode = videoPromptModeSchema.safeParse(raw.videoPromptMode);
    if (mode.success) data.videoPromptMode = mode.data;
    if (typeof raw.durationSeconds === 'number' && Number.isFinite(raw.durationSeconds) && raw.durationSeconds > 0) data.durationSeconds = raw.durationSeconds;
    if (typeof raw.seed === 'number' && Number.isInteger(raw.seed)) data.seed = raw.seed;
    const params = asBag(raw.toolParams);
    if (params && Object.keys(params).length) data.toolParams = params;
    const settings = asBag(raw.settings);
    const varsIn = asBag(settings?.vars);
    if (varsIn) {
      const vars: Record<string, string> = {};
      for (const [name, item] of Object.entries(varsIn)) {
        if (SETTINGS_VAR_KEY.test(name) && typeof item === 'string' && item.length <= 4000) vars[name] = item;
      }
      data.settings = { vars };
    }
    const parsed = canvasNodeSchema.safeParse({ id, type: type.success ? type.data : node.type, position: { x, y }, data });
    if (!parsed.success) return null;
    nodes.push(parsed.data);
  }
  const ids = new Set(nodes.map((node) => node.id));
  const order = Array.isArray(snapshot.edgeOrder) ? snapshot.edgeOrder.filter((id): id is string => typeof id === 'string') : Object.keys(edgeBag);
  const seen = new Set<string>();
  const edges: CanvasEdge[] = [];
  for (const id of [...order, ...Object.keys(edgeBag)]) {
    if (seen.has(id)) continue;
    seen.add(id);
    if (edgeBag[id] === undefined) continue;
    const edge = asBag(edgeBag[id]);
    if (!edge) return null;
    const parsed = canvasEdgeSchema.safeParse({
      id: text(edge.id) || id,
      source: text(edge.source),
      sourceHandle: text(edge.sourceHandle),
      target: text(edge.target),
      targetHandle: text(edge.targetHandle),
    });
    if (!parsed.success || !ids.has(parsed.data.source) || !ids.has(parsed.data.target)) return null;
    edges.push(parsed.data);
  }
  const previous = new Map((groups ?? []).map((group) => [group.id, group]));
  const restored: CanvasGroup[] = [];
  for (const [key, value] of Object.entries(groupBag)) {
    const group = asBag(value);
    if (!group) return null;
    const id = text(group.id) || key;
    const prior = purpose === 'restore' ? previous.get(id) : undefined;
    const color = canvasGroupColorSchema.safeParse(group.color);
    const recorded = Array.isArray(group.nodeIds) ? group.nodeIds.filter((id): id is string => typeof id === 'string') : [];
    // Restore alone keeps legacy members; a recorded empty list is authoritative.
    const nodeIds = Array.isArray(group.nodeIds) ? recorded : prior?.memberIds ?? [];
    const kind = canvasGroupKindSchema.safeParse(group.kind);
    const params = asBag(group.params);
    const parsed = canvasGroupSchema.safeParse({
      id,
      title: (text(group.title) ?? prior?.title ?? '').slice(0, 120),
      color: color.success ? color.data : prior?.color ?? 'slate',
      kind: kind.success ? kind.data : prior?.kind ?? 'custom',
      memberIds: nodeIds,
      ...(typeof group.collapsed === 'boolean' ? { collapsed: group.collapsed } : {}),
      ...(params ? { params } : prior?.params ? { params: prior.params } : {}),
    });
    if (!parsed.success) return null;
    restored.push(parsed.data);
  }
  if (restored.length > 200) return null;
  return { title, nodes, edges, groups: normalizeCanvasGroups(restored, nodes) };
}

export function planCanvasRevision(project: { groups?: readonly CanvasGroup[] }, currentVersion: number, version: number, steps: readonly RevisionStep[], purpose: GraphPurpose = 'restore'): { ok: true; graph: RestoredCanvasGraph } | { ok: false; reason: CanvasRevisionFailure } {
  const reconstructed = reconstructHistorySnapshot(project, currentVersion, version, steps);
  if (!reconstructed.ok) return reconstructed;
  const graph = graphFromHistorySnapshot(reconstructed.snapshot, project.groups, purpose);
  return graph ? { ok: true, graph } : { ok: false, reason: 'invalid' };
}

function previewImage(node: CanvasNode): string | undefined {
  const pick = (url: string | undefined, kind: string | undefined) => {
    if (!url || !/^https?:\/\//i.test(url) || (kind && kind !== 'image') || MEDIA_FILE.test(url)) return undefined;
    return url;
  };
  return pick(node.data.mediaUrl, node.data.mediaKind) ?? pick(node.data.outputUrl, node.data.outputKind);
}

export function revisionViewFromGraph(version: number, currentVersion: number, graph: RestoredCanvasGraph): CanvasRevisionView {
  return {
    version,
    current: version === currentVersion,
    title: graph.title,
    nodes: graph.nodes.map((node) => {
      const imageUrl = previewImage(node);
      return {
        id: node.id,
        type: node.type,
        data: structuredClone(node.data),
        x: node.position.x,
        y: node.position.y,
        label: node.data.label?.trim() || node.data.fileName?.trim() || node.data.modelId?.trim() || node.type,
        detail: (node.data.text || node.data.prompt || '').replace(/\s+/g, ' ').trim().slice(0, 180),
        ...(imageUrl ? { imageUrl } : {}),
      };
    }),
    edges: graph.edges.map((edge) => ({ ...edge })),
    groups: graph.groups.map((group) => ({ id: group.id, title: group.title, color: group.color, nodeIds: group.memberIds, kind: group.kind, ...(group.collapsed === undefined ? {} : { collapsed: group.collapsed }) })),
  };
}
