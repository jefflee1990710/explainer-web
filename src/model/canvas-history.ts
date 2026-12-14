import type { CanvasNodeData, CanvasEdge, CanvasGroup } from './canvas';

export type HistoryValue = string | number | boolean | null | HistoryValue[] | { [key: string]: HistoryValue };
export type CanvasHistoryChange = { path: string; kind: 'added' | 'changed' | 'removed'; before?: HistoryValue; after?: HistoryValue };
export type CanvasHistorySource = 'manual' | 'assistant' | 'collaboration' | 'generation' | 'baseline' | 'restore';
export type CanvasRevisionFailure = 'not_found' | 'truncated' | 'gap' | 'invalid' | 'running' | 'conflict' | 'forbidden' | 'current';
// Safe canvas picture reconstructed from history. It is not the private project document.
export type CanvasRevisionView = {
 version: number; current: boolean; title: string;
 nodes: { id: string; type: string; x: number; y: number; label: string; detail: string; imageUrl?: string; data?: CanvasNodeData }[];
 edges: (Pick<CanvasEdge, 'id' | 'source' | 'target'> & Partial<Pick<CanvasEdge, 'sourceHandle' | 'targetHandle'>>)[];
 groups: { id: string; title: string; color: string; nodeIds: string[]; kind?: CanvasGroup['kind']; collapsed?: boolean }[];
};
export type CanvasRevisionSummary = {
 version: number; createdAt: string; actor: string; source: CanvasHistorySource;
 counts: { added: number; changed: number; removed: number };
};
export type CanvasRevisionDetail = CanvasRevisionSummary & { changes: CanvasHistoryChange[]; detailsTruncated?: boolean };
export type CanvasRevisionPage = { revisions: CanvasRevisionSummary[]; nextBefore: number | null; currentVersion: number };
