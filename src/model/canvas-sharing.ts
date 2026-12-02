import type { ObjectId } from "mongodb";

export type CanvasInvitationStatus = "sending" | "pending" | "accepted" | "declined" | "revoked" | "send_failed";
export type CanvasInvitation = {
  _id: ObjectId;
  canvasId: ObjectId;
  inviterUserId: string;
  email: string;
  tokenHash: string;
  status: CanvasInvitationStatus;
  acceptedUserId?: string;
  createdAt: Date;
  updatedAt: Date;
  expiresAt: Date;
};
export type CanvasSharingIdentity = { userId: string; email?: string; emailVerified: boolean };
export type CanvasInvitationDto = {
  id: string; canvasId: string; email: string; status: CanvasInvitationStatus;
  createdAt: string; expiresAt: string;
};
export type PendingCanvasInvitationDto = Omit<CanvasInvitationDto, "email">;
export type CanvasSharingDto =
  | { canvasId: string; role: "owner"; editorCount: number; editors: { userId: string; email?: string }[]; invitations: CanvasInvitationDto[] }
  | { canvasId: string; role: "editor"; editorCount: number };
export type RespondCanvasInvitationInput = { invitationId: string; response: "accept" | "decline"; token?: string };
export type CanvasInvitationResponseDto = { canvasId: string; status: "accepted" | "declined" };
export type CanvasSharingErrorCode = "unauthenticated" | "unverified_email" | "forbidden" | "invalid_input" | "invitation_unavailable" | "rate_limited" | "delivery_failed" | "sharing_unavailable";
export type CanvasSharingActionResult<T> = { ok: true; data: T } | { ok: false; code: CanvasSharingErrorCode };
