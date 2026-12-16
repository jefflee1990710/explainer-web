import type { SyntheticEvent } from "react";
import { pauseOtherVideos } from "@/presentation/components/project/exclusive-video";

export function handleCanvasMediaPlay(event: SyntheticEvent<HTMLDivElement>) {
  const current = event.target;
  if (!(current instanceof HTMLMediaElement)) return;
  const group = current.closest("[data-canvas-playback-group]");
  // Timeline tracks play together as one preview, including transitions and music.
  const root = event.currentTarget;
  for (const preview of root.querySelectorAll("[data-canvas-playback-group]")) {
    if (preview !== group) preview.dispatchEvent(new Event("canvas-playback-stop"));
  }
  const others = Array.from(root.querySelectorAll<HTMLMediaElement>("video, audio"))
    .filter((media) => !group?.contains(media));
  pauseOtherVideos(current, others);
}
