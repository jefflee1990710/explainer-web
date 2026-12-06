"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import type { TokenRequest, PubSubClient } from "@ably/pubsub-device";
import type { CanvasProjectDto } from "@/model/canvas-dto";
import { CANVAS_CHAT_EVENT, CANVAS_SAVED_EVENT } from "@/service/canvas/core/realtime";

export function useSharedCanvasRefresh(project: CanvasProjectDto, accept: (project: CanvasProjectDto) => void) {
  const router = useRouter();
  useEffect(() => { accept(project); }, [project, accept]);
  useEffect(() => {
    let alive = true;
    let client: PubSubClient | undefined;
    let ready = false;
    let dirty = false;
    let scheduled: ReturnType<typeof setTimeout> | undefined;
    const controller = new AbortController();
    // Coalesce notices and catch up once when a hidden tab becomes visible.
    const refresh = () => {
      if (!alive) return;
      dirty = true;
      if (document.visibilityState !== "visible" || scheduled !== undefined) return;
      scheduled = setTimeout(() => {
        scheduled = undefined;
        if (document.visibilityState !== "visible") return;
        dirty = false;
        router.refresh();
      }, 50);
    };
    const visible = () => { if (document.visibilityState === "visible" || dirty) refresh(); };
    document.addEventListener("visibilitychange", visible);
    const fallback = window.setInterval(() => { if (!ready) refresh(); }, 8_000);
    // Worker and assistant writes do not all emit editor-save events yet.
    const reconcile = window.setInterval(() => { if (ready) refresh(); }, 60_000);
    const token = async () => {
      const response = await fetch(`/api/canvas/${encodeURIComponent(project.id)}/realtime-token`, { method: "POST", signal: controller.signal });
      if (!response.ok) throw new Error("Canvas realtime unavailable");
      return response.json() as Promise<{ token: TokenRequest; changesChannel: string }>;
    };
    void (async () => {
      const initial = await token();
      const { createClient } = await import("@ably/pubsub-device");
      if (!alive) return;
      let first: TokenRequest | undefined = initial.token;
      client = createClient({ authCallback: (_params, done) => {
        if (first) { const value = first; first = undefined; done(null, value); return; }
        void token().then(value => done(null, value.token), () => done("Canvas realtime unavailable", null));
      }});
      const channel = client.channels.get(initial.changesChannel);
      const update = () => {
        const connected = client?.connection.state === "connected" && channel.state === "attached";
        if (connected && !ready) refresh(); // Recover saves missed during attach or reconnect.
        ready = connected;
      };
      client.connection.on(update);
      channel.on(update);
      await Promise.all([
        channel.subscribe(CANVAS_SAVED_EVENT, refresh),
        channel.subscribe(CANVAS_CHAT_EVENT, () => { if (alive) window.dispatchEvent(new CustomEvent(CANVAS_CHAT_EVENT, { detail: project.id })); }),
      ]);
    })().catch(() => { ready = false; });
    return () => {
      alive = false;
      controller.abort();
      client?.close();
      clearTimeout(scheduled);
      window.clearInterval(fallback);
      window.clearInterval(reconcile);
      document.removeEventListener("visibilitychange", visible);
    };
  }, [router, project.id]);
}
