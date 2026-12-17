---
name: seed-audio-1-5-prompt
description: Use when writing Seed Audio 1.5 voice-over, dialogue or timed sound cues, especially when speakers blur together, directions are spoken or music masks a line.
---

# Seed Audio 1.5 prompts

Separate the words a listener hears from the performance notes. Scro’s current catalog overrides Pika on model availability, reference inputs, video and output settings.

## Quick reference

- **Voice-over** — Open with recording conditions. For a clean read, request one dry, close-miked voice, natural breaths and no backing track or reverb. Describe perceived age, register, texture, articulation, emotion and pace. Quote the script.
- **Scene** — Define each speaker once. Put delivery in brackets before each quoted line, including when breaths or laughs happen. Give the room one quiet ambience and two distinct actions. Use `[SFX]` and `[BGM]` for separate cues, specifying distance, overlap and how each ends.
- **Timeline** — Give each event a range in seconds. Write pauses as events and say what remains audible. For video where supported, identify speakers by stable visual cues and time sounds to cuts.
- **References** — Where supported, use one clean solo recording per voice. Keep attachment order stable and repeat the matching Pika tag such as `@Audio1` on every relevant line.

## Example — radio play

```text
Speak only quoted dialogue. Skip names, timecodes and directions.
Jo, woman in her forties, low grainy alto, measured and alert.
Kit, young adult man, bright tenor, clipped and eager.
[0.0s:9.0s] [Background] Faint wind outside the cabin, fading at the end.
[0.0s:1.0s] [SFX] A nearby latch clicks twice.
[1.0s:3.0s] Jo [quietly, slight inhale first] “Did you lock it?”
[3.0s:4.0s] [Pause] Wind alone.
[4.0s:6.0s] Kit [proudly] “From the outside.”
[6.0s:7.0s] [SFX] A hard rattle at the door.
[7.0s:9.0s] Jo [flat, slower] “We're inside.”
```

## Troubleshooting

- **Missing words or spoken labels** — Check against the script, repeat the dialogue-only instruction and give crowded lines more time.
- **Buried voice or missed cut** — Duck music during speech. Compare cues with playback and adjust one start time at a time.
- **Standalone music or effects rejected** — Pika reports moderation issues for these requests. Choose a dedicated music or effects tool.

Source — [Pika Academy, Seed Audio 1.5](https://pika.art/learn/seed-audio-1-5-prompt-guide)
