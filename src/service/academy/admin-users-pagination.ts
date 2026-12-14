export const USERS_PAGE_SIZE = 50;

export type UsersSortKey = "name" | "email" | "createdAt" | "remainingUsd" | "totalTopupUsd";
export type UsersSort = { sort: UsersSortKey; direction: "asc" | "desc" };

export function resolveUsersSort(sort?: string, direction?: string): UsersSort {
  if (!["name", "email", "createdAt", "remainingUsd", "totalTopupUsd"].includes(sort ?? "")) {
    return { sort: "createdAt", direction: "desc" };
  }
  return { sort: sort as UsersSortKey, direction: direction === "asc" || direction === "desc" ? direction : sort === "createdAt" ? "desc" : "asc" };
}

export function nextUsersSort(current: UsersSort, key: UsersSortKey): UsersSort {
  return { sort: key, direction: current.sort === key && current.direction === "asc" ? "desc" : "asc" };
}

export function usersPageHref(page: number, sort: UsersSort): string {
  return `/scroadmin/users?${new URLSearchParams({ page: String(page), ...sort })}`;
}

export function resolveUsersPage(raw: string | undefined, total: number): number {
  const requested = raw && /^[1-9]\d*$/.test(raw) ? Number(raw) : 1;
  if (!Number.isSafeInteger(requested)) return 1;
  return Math.min(requested, Math.max(1, Math.ceil(total / USERS_PAGE_SIZE)));
}
