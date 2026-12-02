import type { CanvasProject } from "@/model/canvas";

type Membership = Pick<CanvasProject, "clerkUserId" | "editorUserIds">;
// Pending invitations deliberately never participate in canvas authorization.
export function canvasMemberFilter(userId: string) {
  return { $or: [{ clerkUserId: userId }, { editorUserIds: userId }] };
}
export function canvasRole(project: Membership | null | undefined, userId: string): "owner" | "editor" | null {
  if (!project || !userId) return null;
  if (project.clerkUserId === userId) return "owner";
  return project.editorUserIds?.includes(userId) ? "editor" : null;
}
export function canAccessCanvas(project: Membership | null | undefined, userId: string): boolean {
  return canvasRole(project, userId) !== null;
}
