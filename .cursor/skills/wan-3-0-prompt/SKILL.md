---
name: wan-3-0-prompt
description: Use when writing Wan 3.0 prompts for timed sequences, still animation or targeted edits, especially with unwanted cuts, speech or music.
---

# Wan 3.0

Start with subject, setting and movement. For finer control add travel distance, pace, light, framing, angle, lens, camera path and style. Tie audible events to visible causes. Scro's current catalog overrides Pika's availability, modes and limits.

## Quick reference

Scro's `openrouter:alibaba/wan-3.0` accepts text and optional frame inputs only. Skip Omni, edit, extension, attachment tags and audio switches in Scro.

- **Omni** — Pika recommends up to two characters. Identify attachments in order and repeat the tag where it matters. Borrow a camera path from `@Video 1`, a face from `@Image 1` or just the timbre from `@Audio 1`.
- **Timing** — Give each numbered shot a time range, camera position and one action. For an unbroken take, use time ranges along one camera path and specify “one continuous take.”
- **Sound** — Quote the line and direct emotion, pitch contour, pace, timbre and accent. For effects, name the object, action and surrounding ambience. Give the score a style and entry and exit times.
- **Frames** — Describe only movement and camera. Pace small details like a sleeve lifting slowly in a breeze. Use “static shot” to hold the framing.
- **Edit** — Name the target and change, then preserve everything else. For an extension, describe only what follows.

## Troubleshooting

If the model cuts during a reveal, describe how the camera reaches the detail. To retain location sound without extra voices or score, explicitly exclude both. For full silence use the audio switch where available.

## Example

> A clockmaker tests a brass bell in a sunlit workshop.
>
> Shot 1 [0–3s] — Fixed macro on the spring as the clockmaker slowly pulls the hammer back two centimeters.
>
> Shot 2 [3–6s] — Side close-up. The hammer strikes once and rebounds.
>
> Sound — A dry spring creak, then a bright ring at 3s decaying into the workshop fan's hum. No dialogue throughout. No background music.

[Source: Pika Academy](https://pika.art/learn/wan-3-0-prompt-guide)
