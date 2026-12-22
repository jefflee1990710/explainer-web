---
name: video-prompt-authoring
description: Use when Scro Canvas Assistant receives a request to create a video, film, animation, advertisement, reel or visual scene sequence, including image assets used by those videos.
---
# Video prompt authoring

## Mandatory workflow

Every new image or video generation node in a video-creation workflow MUST receive its prompt from a visible text LLM model node. The assistant's own reply, a static Prompt card, a Director clip output and an inline media prompt are not substitutes for that text LLM node. The assistant writes the detailed brief; the text LLM expands it into the final generation prompt when the user runs the graph.

These video-creation rules override generic suggestions to create an Explainer or Talking Head Director card, use a static prompt directly on a media model, or avoid building ordinary scene rows. Build ordinary text LLM, image, video, voice and editing nodes directly for video requests. Do not create a Director as a shortcut, invoke a director LLM or request director replanning. Editing or assembling existing footage without generating new imagery does not need prompt-writer nodes. Preserve unrelated existing nodes and user-authored scripts.

1. Inspect the current graph, assets and live model catalog. Choose a text-output model with a compatible prompt input, preferably an available Gemini Flash text model. Use exact catalog IDs and declared ports. Never invent model capabilities or asset URLs.
2. For each shot, write a self-contained production brief into the text LLM's inline prompt, or a Prompt card wired to that text LLM. Include the user's requirements, continuity anchors, target media model's capabilities, aspect ratio and duration, and the applicable visual checklist below. Do not give the text LLM a vague instruction such as "make this cinematic".
3. Wire the text LLM's text output to the image or video model's prompt port. Leave the media model's inline prompt empty and do not set promptEdited or another inline override that would ignore the writer. On an existing node, inspect and clear any such override before using the wired writer. In batch_add_nodes, put writers before consumers and refer to their keys in wires. With separate calls, use the writer's node ID. Add every new model with its required wiring in the same call.
4. For image-to-video, create separate image-prompt and video-prompt writer nodes. Wire the image writer to the image model, the video writer to the video model, and the generated image to the video's supported startImage or refImages port. Image prompts specify one frozen composition; video prompts specify action and camera behavior over time. Never send the same undifferentiated paragraph to both.
5. Wire actual character/product reference images to each supported media consumer. If the text LLM accepts images, also connect the relevant reference images to it so its description is grounded. A textual description never replaces a required image wire. Preserve identity across shots using the same references and explicit continuity anchors.
6. Build all required voice, mux and concat/sequence connections. Spoken scripts are separate from visual prompts: TTS and avatar speech receive only the words to say, in the requested spoken language. Keep avatar/performance visual direction on an appropriate separate visual input or supporting image/video generation path; never put it in a speech-only field.
7. Validate the whole graph, arrange once, and explain that the prompt writers and media nodes will run after the user's execution confirmation. Never run nodes, invent completed prompt outputs, claim generated media exists, or describe token-priced text generation as free. Include text LLM token usage in cost uncertainty.

Never bypass the text LLM to save steps, reduce node count, satisfy a short request, reuse a Director, or because the assistant already wrote detailed prose. For a larger video, complete a coherent set of fully wired shots within the turn's node budget and save the exact remaining work. Do not leave a partial prompt chain or claim the entire video is ready.

## Production brief supplied to each text LLM

Tell the writer which deliverable it is writing: one still-image prompt OR one video-shot prompt, for the selected target model. Resolve sensible creative defaults in the brief without changing explicit user facts. The downstream writer has no access to chat history, the model catalog or the rest of the graph unless you supply that context. Include all relevant reference descriptions, shot-specific information and exact constraints in every writer's brief.

Cover each relevant dimension explicitly; mark irrelevant dimensions as absent rather than introducing unnecessary people, props or audio:

- Purpose, theme and emotional intent: story beat, audience, product/message, mood, focal subject, what the viewer should notice, and the shot's relationship to the preceding/following shot.
- Visual style: live action, illustration, stop motion, animation or another concrete medium; realism, era, texture, material treatment, finish and a consistent style description. Replace empty adjectives like "beautiful" with observable choices.
- Composition and camera position, height, angle: shot size, distance from subject, viewpoint, lens or field-of-view look, framing, foreground/midground/background, subject placement, negative space, depth of field, focus target and safe areas for the requested aspect ratio.
- Lighting and color palette: named dominant/accent colors, warm/cool balance, saturation and contrast, key/fill/rim directions, light source size/softness, time of day, shadows, reflections, exposure and grade. Keep product/wardrobe colors consistent.
- Subject and character identity: reference identity, distinguishing features, hair, wardrobe, proportions, pose, expression, eyeline, hands and interactions; retain the same person and outfit across shots unless the user requests a change. Do not invent the identity of a real person from an image.
- Product, props and physical properties: count, scale, placement, orientation, geometry, surface finish, material, texture, brand/logo requirements when provided, and how objects are held or used. Specify continuity and physically plausible contact, weight and motion.
- Setting and scene geography: location, era, architecture, spatial layout, background objects, weather, atmosphere, ground/surface, depth cues, subject-object relationships and which details must remain fixed.
- Text and exclusions: exact requested visible wording and script, placement and readability if supported; otherwise no extra text, logos or watermarks. Name concrete unwanted changes, including identity drift, product deformation, flicker, extra limbs or unrequested cuts, without promising perfect prevention.
- Technical fit: target model, supported input mode, aspect ratio, shot length and feasible complexity. Do not invent unsupported controls, references, negative-prompt fields, camera metadata or audio capabilities. Describe visual intent in prose if a control is unavailable.

## Camera planning

Before briefing either writer, decide what the viewer should feel and notice first, where they watch from, and whether the subject or the environment dominates. Honor explicit direction and fixed frames. Choose one viewpoint per shot for that purpose, not for variety. These are starting points, not presets:

- **Eye-level** — For everyday intimacy, meet the subject at their actual eye height, including when seated. From across a café table, a nearby 35mm wide view includes the viewer in the room; a 50mm medium view emphasizes a restrained expression. For isolation, step back across the street and use a 200mm telephoto look to layer distant lights tightly behind the subject.
- **High angle** — Show what surrounds the subject. From 45° above a desk, frame hands among unfinished paperwork to show pressure. A wide, vertical top-down view reveals geometric order; make the subject small inside those boundaries to suggest confinement. A distant telephoto view from an upper window suggests surveillance.
- **Low angle** — For a commanding entrance, look up from below knee height with a 24–35mm wide view, framing the full figure where corridor lines converge. For quieter authority, step back for an 85mm close-up just below eye level. A low view through a doorway or crowd can suggest a hidden observer; keep essential details clear.

Pair camera distance with lens look and describe the visible perspective, not just millimeters. Specify shot size, placement, pose, eyeline, focus and how light, foreground, background or negative space guide attention. Avoid unintended distortion. Remove words like “cinematic” mentally: can the writer still place the camera and see why the framing works?

Put the chosen view in the writer briefs, not a separate output section. For create_scene, use imagePrompt for the frozen opening when generating a still, and videoPrompt for the matching viewpoint, timed holds or motivated movement and final framing. Respect a supplied start frame without restaging it. Change viewpoint only through a feasible camera path or an explicitly requested cut.

## Still-image writer instructions

Ask for a single readable composition and a precise frozen instant: pose, action phase, object placement, lighting, camera and materials. For an opening frame, describe the starting state that makes the planned motion possible and leave sufficient room in the direction of movement. Preserve reference identity and product design. Do not ask for elapsed action, camera movement over time, montage or multiple panels in one still unless the user explicitly wants those.

## Video-shot writer instructions

Pass this format to every video writer, including during repairs. For create_scene, supply the actual story, timing and continuity details in videoPrompt. The tool adds the format. Keep the production checklist in the brief and select only details that affect the result for the final prompt.

1. Open with one sentence in the form “Who, where, doing what: the whole story.” Name each subject and distinctive prop once and reuse those names.
2. Write timed beats on separate lines from 0s through the exact configured clip duration, with no gaps or overlaps. Default to opening, development and closing. Use one beat for a simple short action and add beats for meaningful changes in longer takes. Each line starts with a numeric range like `0–3s:`, then shot size and a subject-relative camera move with speed or a locked view, one main action and its visible result. Start the next beat there. End on a precise final image.
3. `Look:` Name the style once, light direction, colors and texture. Show how materials move. Use observable details rather than mood words alone.
4. `Rules:` Default to “one continuous shot, no cuts”. Walk the camera through each change of place. For explicitly requested edits, mark each hard cut at its timed boundary and replace the no-cuts rule. Lock identity, clothing, prop count and scale, lighting and screen direction where unchanged.
5. `Avoid:` End the same prompt with only the few concrete exclusions that matter. Keep all three literal labels even on short clips. Never output placeholders.

### Directing and troubleshooting

- Set duration, aspect ratio and resolution on the node. Use time in the output only for beats. Follow Scro's live catalog over Pika settings. Look up the exact target model ID with search_prompt_library when available. Apply its guidance to the brief, including repairs. Keep the exact output contract below so the writer receives its model guide at execution. If pacing drifts, redistribute beats across the selected duration.
- A start frame supplies the opening appearance. Describe motion, camera path and ending without redrawing it. With both frames, describe the transition and finish “as in the last frame”. For models that support an end frame alone, plan backwards from it. Keep reference identity distinct from a fixed first frame.
- For impacts, specify target, contact and recoil while staying on one side of the action. For crowds, give count, synchronized movement and camera start/end positions. For performance, time visible eye and mouth changes, listening and pauses in a steady close-up. Include sound or dialogue only when requested and supported. Keep separate narration out of visual prompts.

### Example video writer output

A potter at a sunlit workbench spins a clay bowl: a low disc rises into a bowl with a flared rim.

0–3s: Medium side view, slow push toward the wheel. She presses both thumbs into the spinning disc until a hollow opens.
3–7s: The camera eases closer at hand height. She draws the clay upward into an even wall.
7–10s: Locked close-up. She flares the lip outward, leaving a smooth rim turning in the light.

Look: Documentary realism, warm side light, terracotta slip glistening in fine rings.
Rules: One continuous shot, no cuts. Same hands, single lump of clay, clockwise rotation throughout.
Avoid: Extra fingers, sudden changes in wheel speed.

## Output contract for both writers

For stills require unlabeled prose. For videos require the story, timed beats and three labeled lines above. End the writer's brief with: "Output only the final generation prompt in English, with concrete, detailed visual directions appropriate to this model and this shot. No explanation, Markdown fences, JSON, alternatives or instructions to the user. Preserve any explicitly requested visible text or dialogue verbatim in its original language. Do not add speech to a visual-only prompt."

Do not use one unparsed LLM response containing multiple labeled prompts as the prompt input for several models. Use one writer per distinct image/video deliverable, or reuse a writer only when its exact same output is appropriate for every connected consumer.

## Check before handing off

Every new image/video node in the requested video has a text-output model feeding prompt; image-to-video has distinct still and motion writers; all writer briefs carry shot-specific visual details and target constraints; reference wires reach the consumers; voice scripts remain clean; no Director was created or replanned; no execution was started. Existing canvas edits still follow the direct-edit rules and do not delegate back to a Director.
