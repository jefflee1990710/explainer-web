import type { CanvasProject } from "@/model/canvas";
import type { CanvasInvitation } from "@/model/canvas-sharing";

export interface SharingTransaction {
  getProject(): Promise<CanvasProject | null>;
  saveEditors(userIds: string[]): Promise<void>;
  listInvitations(): Promise<CanvasInvitation[]>;
  saveInvitation(invitation: CanvasInvitation): Promise<void>;
  takeInviteQuota(userId: string, now: Date): Promise<boolean>;
}
export interface SharingRepository {
  read<T>(canvasId: string, work: (tx: SharingTransaction) => Promise<T>): Promise<T>;
  transaction<T>(canvasId: string, work: (tx: SharingTransaction) => Promise<T>): Promise<T>;
  findInvitation(id: string): Promise<CanvasInvitation | null>;
  pendingForEmail(email: string, now: Date): Promise<CanvasInvitation[]>;
}
