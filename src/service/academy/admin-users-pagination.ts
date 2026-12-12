export const USERS_PAGE_SIZE = 50;

export function resolveUsersPage(raw: string | undefined, total: number): number {
  const requested = raw && /^[1-9]\d*$/.test(raw) ? Number(raw) : 1;
  if (!Number.isSafeInteger(requested)) return 1;
  return Math.min(requested, Math.max(1, Math.ceil(total / USERS_PAGE_SIZE)));
}
