// Analytics needs route categories, never private workspace identifiers or URL parameters.
export function analyticsPath(raw: string): string {
  const path = raw.split(/[?#]/)[0] || "/";
  if (path === "/app/canvas" || path === "/app/canvas/") return "/app/canvas";
  if (path.startsWith("/app/")) {
    return path.split("/").map((part, index) => index > 2 ? "[id]" : part).join("/");
  }
  return path.startsWith("/") ? path : "/";
}

export function analyticsReferrer(raw: string): string {
  try { return `${new URL(raw).origin}/`; } catch { return ""; }
}
