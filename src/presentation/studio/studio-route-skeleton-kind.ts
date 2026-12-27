import { cleanRoutePathname } from "@/presentation/studio/route-transition-href";

export type StudioRouteSkeletonKind =
  | "canvas-dashboard"
  | "canvas-editor"
  | "room"
  | "library";

// Old studio URLs now redirect into the canvas dashboard.
const CANVAS_HOME_PREFIXES = [
  "/app/explainers",
  "/app/talking-heads",
  "/app/stories",
  "/app/life",
  "/app/scroswap",
  "/app/teleport",
  "/app/posts",
  "/app/simple",
  "/app/jutsu",
];

function matchesPrefix(path: string, prefix: string) {
  return path === prefix || path.startsWith(`${prefix}/`);
}

// Pick the loading layout that matches the destination page.
export function studioRouteSkeletonKind(pathname: string): StudioRouteSkeletonKind {
  const path = cleanRoutePathname(pathname || "/app");
  if (/^\/app\/canvas\/[^/]+$/.test(path)) return "canvas-editor";
  if (path === "/app" || path === "/app/canvas") return "canvas-dashboard";
  if (CANVAS_HOME_PREFIXES.some((prefix) => matchesPrefix(path, prefix))) {
    return "canvas-dashboard";
  }
  if (path === "/app/videos/new" || /^\/app\/projects\/[^/]+\/videos(\/|$)/.test(path)) {
    return "canvas-dashboard";
  }
  if (path === "/app/room" || path.startsWith("/app/room/")) return "room";
  return "library";
}
