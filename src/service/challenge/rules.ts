// Competition is disabled; keep saved entries and issued credits intact.
export const CHALLENGE_ENABLED = false;

// A campaign only opens after an operator supplies approved rules and an explicit launch time.
export function challengeWindow(start: string | undefined, rules: string | undefined, now = Date.now()) {
  if (!CHALLENGE_ENABLED) return null;
  if (!start || !rules?.trim() || !/(Z|[+-]\d\d:\d\d)$/.test(start)) return null;
  const from = Date.parse(start);
  if (!Number.isFinite(from)) return null;
  const end = from + 30 * 86400000;
  return { now, from, end, open: now >= from && now < end, rules };
}

export function publicPost(value: string) {
  const match = /^https:\/\/(?:www\.)?(?:x|twitter)\.com\/([a-z0-9_]{1,15})\/status\/([1-9]\d{0,19})(?:\?[^\s]*)?$/i.exec(value.trim());
  return match ? { postId: match[2], url: `https://x.com/${match[1]}/status/${match[2]}` } : null;
}
