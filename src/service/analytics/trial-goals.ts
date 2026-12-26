// Agreed 2026-12-27. Keep this baseline fixed when reviewing the first 30 days.
export const trialGoals = [
  ['canvas', '建立 Canvas', 90, 90],
  ['node', '加入節點', 70, 80],
  ['assistant', '向 Assistant 發訊', 0, 40],
  ['generation', '完成首次生成', 10, 50],
  ['checkout', '開始結帳', 0, 10],
  ['paid', '首次實付', null, 3],
] as const;

export function trialWindow(value: string | undefined, now = new Date()) {
  if (!value) return null;
  const start = new Date(value);
  if (!Number.isFinite(+start)) return null;
  const end = new Date(+start + 30 * 86400000);
  return { start, end, active: now >= start, finished: now >= end };
}
