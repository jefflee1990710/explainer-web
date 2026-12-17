---
name: seedream-5-5-prompt
description: Use when drafting Seedream 5.5 prompts for localized edits, realistic composites, consistent product views or multilingual layouts, especially when references conflict or text shifts.
---

# Seedream 5.5 prompts

Set the layout first. Refine materials, lighting and copy in separate passes. Scro’s current catalog overrides Pika on availability, reference limits, resolutions and output modes.

## Quick reference

- **New image** — Specify destination, subject and scene, visual hierarchy, style and constraints in that order. For a new aspect ratio, request reflow and natural background extension.
- **Edit** — Describe the target’s current and desired states. Change one major element per pass. Repeat the exact features to preserve. Save approved inputs with reference order and settings.
- **Region** — Number source and destination on a marked copy and request marker removal. Alternatively, use `bbox=[xmin, ymin, xmax, ymax]` in the prompt. Each axis runs from 0 to 1000, starting at the top left. State what to add or replace and what stays outside.
- **Composite** — Assign references by attachment order and resolve conflicts explicitly. Match scale, perspective, light direction, material reflections and contact shadows.
- **Copy** — Quote each line separately, including punctuation, dates and prices. Assign language, alignment, weight, spacing and margins. Check every character at display size.

## Example — bilingual gallery sign

> In Image 1, add lettering to the blank wall in bbox=[80, 150, 450, 420]. Use Image 2 only for the ink color. Image 1 controls the wall texture and perspective. Left-align two lines with equal left margins. First line, large bold French title “Marées”. Second line, smaller regular English title “Tides”. Let the plaster grain show through the ink. Preserve the sculpture, its shadow and everything outside the box. Add no other text.

## Troubleshooting

- **Unrelated changes** — Restart from the last approved image. Compare untouched areas at full size.
- **Wrong font or repeated lines** — Reserve blank space and typeset precision copy in a design tool.
- **Opaque cutout holes** — If alpha is supported, specify transparent openings separately from translucent material. Test the download against light and dark backgrounds.

Source — [Pika Academy, Seedream 5.5](https://pika.art/learn/seedream-5-5-prompt-guide)
