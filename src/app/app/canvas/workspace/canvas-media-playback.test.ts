import assert from "node:assert/strict";
import { test } from "node:test";
import type { SyntheticEvent } from "react";
import { handleCanvasMediaPlay } from "./canvas-media-playback";

class Media {
  paused = false;
  constructor(readonly group: Group | null = null) {}
  closest() { return this.group; }
  pause() { this.paused = true; }
}

class Group {
  stops = 0;
  contains(media: Media) { return media.group === this; }
  dispatchEvent(event: Event) {
    assert.equal(event.type, "canvas-playback-stop");
    this.stops++;
    return true;
  }
}

test("canvas playback pauses other audio/video while preserving synchronized timeline tracks", () => {
  const original = Object.getOwnPropertyDescriptor(globalThis, "HTMLMediaElement");
  Object.defineProperty(globalThis, "HTMLMediaElement", { configurable: true, value: Media });
  try {
    const group = new Group();
    const video = new Media();
    const audio = new Media();
    const clip = new Media(group);
    const music = new Media(group);
    const media = [video, audio, clip, music];
    const root = {
      querySelectorAll: (selector: string) => selector === "video, audio" ? media : [group],
    };
    const play = (target: unknown) => handleCanvasMediaPlay({ target, currentTarget: root } as unknown as SyntheticEvent<HTMLDivElement>);

    play(video);
    assert.equal(video.paused, false);
    assert.equal(audio.paused, true);
    assert.equal(clip.paused, true);
    assert.equal(music.paused, true);
    assert.equal(group.stops, 1);

    for (const element of media) element.paused = false;
    play(clip);
    assert.equal(video.paused, true);
    assert.equal(audio.paused, true);
    assert.equal(clip.paused, false);
    assert.equal(music.paused, false);
    assert.equal(group.stops, 1);

    play(music);
    assert.equal(clip.paused, false);
    assert.equal(music.paused, false);
    play({});
    assert.equal(group.stops, 1);
  } finally {
    if (original) Object.defineProperty(globalThis, "HTMLMediaElement", original);
    else Reflect.deleteProperty(globalThis, "HTMLMediaElement");
  }
});
