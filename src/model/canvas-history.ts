export type HistoryValue = string | number | boolean | null | HistoryValue[] | { [key: string]: HistoryValue };
export type CanvasHistoryChange = { path: string; kind: 'added' | 'changed' | 'removed'; before?: HistoryValue; after?: HistoryValue };
export type CanvasHistorySource = 'manual' | 'assistant' | 'collaboration' | 'generation' | 'baseline';
export type CanvasRevisionSummary = {
 version: number; createdAt: string; actor: string; source: CanvasHistorySource;
 counts: { added: number; changed: number; removed: number };
};
export type CanvasRevisionDetail = CanvasRevisionSummary & { changes: CanvasHistoryChange[]; detailsTruncated?: boolean };
export type CanvasRevisionPage = { revisions: CanvasRevisionSummary[]; nextBefore: number | null; currentVersion: number };
