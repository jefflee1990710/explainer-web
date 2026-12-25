"use client";

import { useEffect, useState } from "react";
import { Bell, BellOff } from "lucide-react";
import { armBrowserNotifications } from "@/presentation/components/app/tasks/browser-generation-notice";
import { canvasNotificationsEnabled, CANVAS_NOTIFICATION_KEY } from "./workspace/canvas-notification-preference";

// Permission prompts only follow a click; completion notices reuse the shared delivery service.
export function CanvasNotificationButton({ isZh }: { isZh: boolean }) {
  const [permission, setPermission] = useState<NotificationPermission | "unsupported">("unsupported");
  const [enabled, setEnabled] = useState(true);
  const [pending, setPending] = useState(false);
  useEffect(() => {
    const refresh = () => {
      setPermission(typeof Notification === "undefined" ? "unsupported" : Notification.permission);
      setEnabled(canvasNotificationsEnabled());
    };
    refresh();
    window.addEventListener("focus", refresh);
    window.addEventListener("storage", refresh);
    return () => {
      window.removeEventListener("focus", refresh);
      window.removeEventListener("storage", refresh);
    };
  }, []);
  const active = permission === "granted" && enabled;
  const blocked = permission === "denied" || permission === "unsupported";
  const label = permission === "unsupported"
    ? (isZh ? "此瀏覽器不支援通知" : "Browser notifications unavailable")
    : permission === "denied"
      ? (isZh ? "通知已封鎖，請在瀏覽器網站設定允許通知" : "Notifications blocked. Allow them in browser site settings.")
      : active ? (isZh ? "關閉節點完成通知" : "Turn off node completion notifications")
        : (isZh ? "開啟節點完成通知" : "Enable node completion notifications");
  async function toggle() {
    setPending(true);
    try {
      const result = Notification.permission === "default" ? await Notification.requestPermission() : Notification.permission;
      setPermission(result);
      if (result !== "granted") return;
      const next = !active;
      // Storage may be disabled in private browsing; browser permission still works.
      try { window.localStorage.setItem(CANVAS_NOTIFICATION_KEY, String(next)); } catch { /* Best effort preference. */ }
      setEnabled(next);
      if (next) armBrowserNotifications();
    } catch { setPermission("unsupported"); }
    finally { setPending(false); }
  }
  const Icon = active ? Bell : BellOff;
  return <button type="button" onClick={() => void toggle()} disabled={blocked || pending}
    aria-label={label} title={label} aria-pressed={active}
    className={`grid size-8 shrink-0 cursor-pointer place-items-center rounded-[10px] border transition disabled:cursor-not-allowed disabled:opacity-50 ${active ? "border-[#c6f24b]/40 bg-[#c6f24b]/10 text-[#c6f24b]" : "border-white/15 bg-white/4 text-white/65 hover:bg-white/10"}`}>
    <Icon className="size-4" aria-hidden="true" />
  </button>;
}
