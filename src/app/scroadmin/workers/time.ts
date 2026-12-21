// Always label operational timestamps in UTC, independent of the server region.
export function utc(date: Date) {
  return date.toISOString().slice(0, 19).replace('T', ' ');
}

export function elapsed(ms: number) {
  const seconds = Math.max(0, Math.floor(ms / 1000));
  if (seconds < 60) return `${seconds} 秒`;
  if (seconds < 3600) return `${Math.floor(seconds / 60)} 分 ${seconds % 60} 秒`;
  return `${Math.floor(seconds / 3600)} 小時 ${Math.floor(seconds / 60) % 60} 分`;
}
