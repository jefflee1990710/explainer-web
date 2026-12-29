"use client";

import { useEffect, useLayoutEffect, useRef } from "react";
import type { CanvasSequence } from "@/model/canvas-sequence";
import type { PlacedClip } from "@/service/canvas/core/sequence";
import type { SequenceSource } from "./use-sequence-sources";
import { previewAudioFrame, previewClipFrames, syncPreviewMedia } from "./sequence-preview-model";
import { SequencePreviewAudio } from "./sequence-preview-audio";

export function useSequencePreview({ seq, placed, sources, totalSec, time, playing, onTime, onStop }: {
  seq: CanvasSequence;
  placed: readonly PlacedClip[];
  sources: Record<string, SequenceSource>;
  totalSec: number;
  time: number;
  playing: boolean;
  onTime: (time: number) => void;
  onStop: () => void;
}) {
  const elements = useRef(new Map<string, HTMLMediaElement>());
  const graph = useRef<SequencePreviewAudio | null>(null);
  const latest = useRef({ seq, placed, sources, totalSec, time, playing, onTime, onStop });
  const clock = useRef({ time, stamp: 0, emitted: time, force: true });
  const activeIds = useRef(new Set<string>());

  // Compare with our last emitted playhead so parent echoes never restart the clock.
  useLayoutEffect(() => {
    latest.current = { seq, placed, sources, totalSec, time, playing, onTime, onStop };
    if (Math.abs(time - clock.current.emitted) > 0.001 || !playing) {
      Object.assign(clock.current, { time, stamp: performance.now(), emitted: time, force: true });
    }
  }, [seq, placed, sources, totalSec, time, playing, onTime, onStop]);

  const disposal = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => {
    clearTimeout(disposal.current);
    graph.current ??= new SequencePreviewAudio();
    return () => {
      // StrictMode replays effects with the same media nodes. Preserve their audio sources.
      disposal.current = setTimeout(() => {
        graph.current?.dispose();
        graph.current = null;
      }, 0);
    };
  }, []);

  useEffect(() => {
    const c = clock.current;
    const registry = elements.current;
    c.time = playing && latest.current.time >= latest.current.totalSec ? 0 : latest.current.time;
    c.stamp = performance.now();
    c.force = true;
    activeIds.current.clear();
    if (playing) graph.current?.resume();
    let raf = 0;
    let lastStamp = c.stamp;

    const sync = (stamp: number) => {
      const state = latest.current;
      const t = Math.min(state.totalSec, Math.max(0, c.time + (playing ? (stamp - c.stamp) / 1000 : 0)));
      const running = playing && t < state.totalSec;
      const frames = previewClipFrames(state.placed, t);
      const nextIds = new Set<string>();
      const syncElement = (id: string, active: boolean, local: number, gain: number, main: boolean, speed = 1) => {
        const el = elements.current.get(id);
        if (!el) return;
        const force = c.force || !activeIds.current.has(id);
        if (active && el.readyState >= 1) nextIds.add(id);
        if (active || activeIds.current.has(id)) graph.current?.set(el, active ? gain : 0, main);
        syncPreviewMedia(el, active, local, running, speed, force);
      };
      const voice = state.seq.tracks.overlay.find(l=>l.kind==='video' && l.id===state.seq.primaryAudio);
      for (const p of state.placed) {
        const frame = frames.find((f) => f.placed.clip.id === p.clip.id);
        syncElement(`clip:${p.clip.id}`, Boolean(frame), frame?.local ?? p.inSec, voice ? 0 : frame?.gain ?? 0, true, p.clip.speed || 1);
        if (state.seq.background?.blur) syncElement(`blur:${p.clip.id}`,Boolean(frame),frame?.local ?? p.inSec,0,false,p.clip.speed);
      }
      const duck = graph.current?.duck((stamp - lastStamp) / 1000, c.force) ?? 1;
      for (const item of state.seq.tracks.audio) {
        const frame = previewAudioFrame(item, state.sources[item.ref]?.durationSec, state.totalSec, t);
        syncElement(`audio:${item.id}`, frame.active, frame.local, frame.gain * (item.duck ? duck : 1), false);
      }
      for (const layer of state.seq.tracks.overlay) {
        if (layer.kind !== "video") continue;
        const end = layer.endSec !== undefined && layer.endSec > layer.startSec ? layer.endSec : state.totalSec;
        const duration = layer.ref ? state.sources[layer.ref]?.durationSec : undefined;
        const local = (t - layer.startSec)*(layer.speed ?? 1)+(layer.inSec ?? 0);
        syncElement(`layer:${layer.id}`, t >= layer.startSec && t < end && (duration === undefined || local < duration), local, voice === layer || state.seq.speaker?.id===layer.id ? 1 : 0, true, layer.speed);
      }
      activeIds.current = nextIds;
      c.force = false;
      lastStamp = stamp;
      if (playing) {
        c.emitted = t;
        state.onTime(t);
        if (!running) {
          state.onStop();
          return;
        }
      }
      // Paused frames also retry after loadedmetadata and small external scrubs.
      raf = requestAnimationFrame(sync);
    };
    raf = requestAnimationFrame(sync);
    return () => {
      cancelAnimationFrame(raf);
      for (const el of registry.values()) el.pause();
    };
  }, [playing]);

  // A stable ref registry avoids detach/attach work when only the playhead changes.
  const callbacks = useRef(new Map<string, (el: HTMLMediaElement | null) => void>());
  return (id: string) => {
    let callback = callbacks.current.get(id);
    if (!callback) {
      callback = (el) => {
        if (el) elements.current.set(id, el);
        else {
          const previous = elements.current.get(id);
          previous?.pause();
          if (previous) graph.current?.set(previous, 0, id.startsWith("clip:"));
          elements.current.delete(id);
        }
      };
      callbacks.current.set(id, callback);
    }
    return callback;
  };
}
