"use client";

import { useEffect, useRef, useState } from "react";
import { createClient, type PubSubClient, type TokenRequest } from "@ably/pubsub-device";
import { onlineSessions } from "./collaborator-presence";

export type CanvasPeer = ReturnType<typeof onlineSessions>[number];
export type PresenceStatus = "connecting" | "connected" | "reconnecting" | "unavailable";

export function useCanvasPresence(canvasId: string) {
  const [peers, setPeers] = useState<CanvasPeer[]>([]);
  const [status, setStatus] = useState<PresenceStatus>("connecting");
  const publish = useRef<(cursor: CanvasPeer["cursor"]) => void>(() => {});
  useEffect(() => {
    let alive = true;
    let realtime: PubSubClient | undefined;
    let lastSent = 0;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const sessionId = crypto.randomUUID();
    const token = async () => {
      const response = await fetch(`/api/canvas/${encodeURIComponent(canvasId)}/realtime-token`, { method: "POST" });
      if (!response.ok) throw new Error(`realtime:${response.status}`);
      return response.json() as Promise<{ token: TokenRequest; channel: string; userId: string; name?: string; avatarUrl?: string }>;
    };
    void (async () => {
      const initial = await token();
      if (!alive) return;
      const profile = { sessionId, name: initial.name, avatarUrl: initial.avatarUrl };
      let first: TokenRequest | undefined = initial.token;
      realtime = createClient({ authCallback: (_params, callback) => {
        if (first) { const value = first; first = undefined; callback(null, value); return; }
        void token().then((result) => callback(null, result.token), () => callback("Realtime authorization unavailable", null));
      }});
      const channel = realtime.channels.get(initial.channel);
      realtime.connection.on((change) => {
        if (!alive) return;
        setStatus(change.current === "connected" ? "connected" : change.current === "failed" ? "unavailable" : "reconnecting");
        if (change.current !== "connected") setPeers([]);
      });
      const refresh = async () => {
        const members = await channel.presence.get();
        if (!alive) return;
        setPeers(onlineSessions(members, sessionId));
      };
      await channel.presence.subscribe(() => { void refresh().catch(() => {}); });
      if (!alive) return;
      await channel.presence.enter({ ...profile, cursor: null, updatedAt: Date.now() });
      await refresh();
      publish.current = (cursor) => {
        if (timer) clearTimeout(timer);
        timer = setTimeout(() => {
          lastSent = Date.now();
          if (alive && realtime?.connection.state === "connected") void channel.presence.update({ ...profile, cursor, updatedAt: Date.now() }).catch(() => {});
        }, Math.max(0, 70 - (Date.now() - lastSent)));
      };
    })().catch(() => { if (alive) setStatus("unavailable"); });
    return () => {
      alive = false;
      if (timer) clearTimeout(timer);
      publish.current = () => {};
      realtime?.close();
    };
  }, [canvasId]);
  return { peers, status, publishCursor: (cursor: CanvasPeer["cursor"]) => publish.current(cursor) };
}
