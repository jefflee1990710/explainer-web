export const CANVAS_NOTIFICATION_KEY = "scro:canvas-completion-notifications";

// Preserve existing notifications until the user explicitly opts out on this browser.
export function canvasNotificationsEnabled(): boolean {
  try { return window.localStorage.getItem(CANVAS_NOTIFICATION_KEY) !== "false"; }
  catch { return true; }
}
