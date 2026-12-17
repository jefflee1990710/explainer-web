---
name: seedance-2-5-prompt
description: Use when writing or repairing Scro video prompts for base Seedance 2.5, especially when references compete, faces drift, motion feels weightless or dialogue misses the beat.
---

# Seedance 2.5 prompts

Give each reference one job and choose one source for timing. Follow `video-prompt-authoring` for the visible writer and output format. Scro’s live catalog takes precedence over [Pika Academy’s Seedance 2.5 guide](https://pika.art/learn/seedance-2-5-prompt-guide).

## Scro quick reference

`openrouter:bytedance/seedance-2.5` only. Flash has different limits. Set 4–30 whole seconds, resolution (480p, 720p, 1080p or 4K) and framing on the node. Supply a prompt in every mode.

- **Text alone** — establish the subject, setting and starting pose.
- **Frames** — `startImage` sets the opening and forces adaptive framing. Describe what moves from that pose. `endImage` requires `startImage`. With both, describe the transition and finish “as in the last frame”. Exclude all reference inputs.
- **References** — up to 30 `refImages`, one `video` and one `refAudio`. Audio alone is valid. Map names to actual wired assets in order. An appearance reference leaves the opening pose free.

## Writer directions

1. Open with one sentence naming who does what, where and how it ends. Immediately assign any references. Specify what to borrow and what to discard.
2. Cover zero through the configured duration in contiguous timed lines. Give each a shot size, camera path and speed or locked view, one change and its visible result. Carry that result forward. Show emotion through a pause, grip or glance.
3. For requested sound, cue ambience, effects and music separately. Give each spoken line a speaker, language, delivery and verbatim words. Keep narration separate.
4. Close with `Look:` for light, palette and texture, `Rules:` for continuity and `Avoid:` for specific failures. Default to one continuous shot. Mark requested cuts at beat boundaries.

## Troubleshooting

- **Conflicting rhythm** — follow the motion clip’s camera and cuts when it drives timing. If music leads, borrow only gestures from video. Align landings and lip-sync to the track. Cut after words.
- **Swapped faces** — assign one image per performer, isolate reactions and return to the same lead.
- **Floating action** — show load, contact and recovery before cutting. Keep feet visible.

## Example writer output

A drummer in a ferry terminal lifts a mallet and strikes a single brass gong.
Image 1 gives the drummer’s face and coat only. Audio 1 sets the tempo.

0–3s: Medium side view, slow push toward the drummer. Her wrist draws back through the count-in.
3–5s: Locked medium view. The mallet hits on the downbeat and rebounds clear.
5–7s: Locked medium view. She lowers the mallet as the gong settles upright.

Look: Documentary realism, cool sidelight, amber reflections rippling over hammered brass.
Rules: One continuous shot, no cuts. Same navy coat, gong on screen right.
Avoid: Double strikes, bent mallet.
