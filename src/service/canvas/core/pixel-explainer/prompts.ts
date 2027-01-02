// Fixed prompt templates for 8-bit explainers. Planned prose fills the slots.

import { mentions, replaceNames, type PixelBrief, type PixelPlan, type PixelScene } from './plan';
import { clock } from './timing';

type Ratio = PixelBrief['aspectRatio'];
const GRID: Record<Ratio, string> = { '9:16': '180 by 320', '16:9': '320 by 180', '1:1': '240 by 240' };
const SHAPE: Record<Ratio, string> = { '9:16': 'vertical 9:16', '16:9': 'widescreen 16:9', '1:1': 'square 1:1' };

// One style line, word for word, in every image and video prompt.
export const pixelStyle = (ratio: Ratio) => `Retro 8-bit 2D pixel art, low internal resolution of about ${GRID[ratio]} with large square pixels on one fixed grid, hard stair-stepped edges, one-pixel dark outlines, a limited palette of 16 flat colours, two-tone shading with sparse checkerboard dithering, simple tile-based backgrounds, no anti-aliasing, no blur, no smooth gradients, choppy sprite animation at about 8 frames per second with held poses.`;

// Characters named in the text. With one character, or none named, the whole cast is meant.
function castIn(plan: PixelPlan, text: string, fallback: boolean) {
  const all = plan.characters.map((c, i) => ({ c, i }));
  const named = all.filter(({ c }) => mentions(text, c.name));
  return named.length || !fallback ? named : all;
}

const side = (plan: PixelPlan, i: number) => i === 0
  ? `always stays on the LEFT of frame and looks screen-right${plan.characters.length > 1 ? '' : ' toward the action'}`
  : 'always stays on the RIGHT of frame and looks screen-left';

export function characterPrompt(plan: PixelPlan, i: number, ratio: Ratio) {
  const c = plan.characters[i]!;
  return `An original 8-bit pixel art character sprite sheet, chunky readable proportions with a slightly large head, on a pure flat neutral grey background (#808080): even grey everywhere, no gradient, no floor, no shadows, flat even light.
The character: ${c.look} Signature detail, always visible: ${c.anchor}
Three evenly spaced panels. Left (larger): head and shoulders facing the viewer. Centre: full body from the front. Right: full body from behind. Neutral standing pose, the whole figure inside each panel with grey space around it. Same character and outfit in all three.
No text, no labels, no colour swatches, no arrows.
${pixelStyle(ratio)}`;
}

export function placePrompt({ place }: PixelPlan, ratio: Ratio) {
  return `An empty 8-bit pixel art background, no people, no animals: ${place.name}. Wide eye-level ${SHAPE[ratio]} view showing the whole layout, with the floor in the lower third and every listed object clearly visible.
Layout: ${place.layout}
Light: ${place.light}
Palette: ${place.palette}
No text, no readable signs, no logos. Signs show abstract colour blocks and simple pictograms.
${pixelStyle(ratio)}`;
}

export function objectPrompt({ object }: PixelPlan, ratio: Ratio) {
  return `An 8-bit pixel art object sheet on a plain white background, flat even light. The object (${object.name}): ${object.look}
Three evenly spaced views: front; three-quarter side; a close-up of its defining detail.
Same object in all three views. No hands, no people. No text, no logos; any label is abstract colour blocks and a simple pictogram.
${pixelStyle(ratio)}`;
}

// Reference order shared by every frame and storyboard: characters, place, object, earlier frame.
function refs(plan: PixelPlan, tag: (n: number) => string) {
  const n = plan.characters.length;
  const names: [string, string][] = [...plan.characters.map((c, i): [string, string] => [c.name, tag(i + 1)]), [plan.object.name, tag(n + 2)]];
  return {
    place: tag(n + 1), object: tag(n + 2), earlier: tag(n + 3),
    fill: (text: string) => replaceNames(text, names),
    key: [...plan.characters.map((c, i) => `${tag(i + 1)} is ${c.name}, a character (signature detail: ${c.anchor}).`),
      `${tag(n + 1)} is the location: ${plan.place.name}.`, `${tag(n + 2)} is the key object: ${plan.object.name}.`].join('\n'),
  };
}

export function boardPrompt(plan: PixelPlan, scene: PixelScene, ratio: Ratio) {
  const r = refs(plan, n => `Image ${n}`);
  const cells = ['Top-left', 'Top-right', 'Bottom-left', 'Bottom-right'];
  return `A full-colour storyboard made of exactly four equal panels in a strict 2 by 2 grid.
Layout: the dividing lines cross at the exact centre of the image, horizontally and vertically. Each panel fills exactly one quarter of the image, edge to edge, with no outer margin and only a hairline divider. Nothing crosses from one panel into another. Every panel is its own ${SHAPE[ratio]} shot.

References:
${r.key}
Keep faces, hair, outfits, colours and the object design identical to the references. Draw only the characters named in each panel. Keep the key object fully inside the panel.
${plan.characters.map((c, i) => `${c.name} ${side(plan, i)}.`).join(' ')}

${scene.shots.map((s, i) => `${cells[i]} panel: ${s.visual}`).join('\n')}

Light: ${plan.place.light}
Style: ${pixelStyle(ratio)}
No text, no numbers, no captions, no speech bubbles, no logos, no character sheet layout, no extra panels.`;
}

export function framePrompt(plan: PixelPlan, scene: PixelScene, which: 'start' | 'end', ratio: Ratio) {
  const r = refs(plan, n => `@image${n}`);
  const start = which === 'start';
  const shot = scene.shots[start ? 0 : scene.shots.length - 1]!.visual;
  const body = start ? scene.start : scene.end;
  const shown = castIn(plan, `${body} ${shot}`, plan.characters.length === 1).map(m => ({ ...m, tag: `@image${m.i + 1}` }));
  return [
    start ? `A single ${ratio} frame from a retro 8-bit pixel art animation: the first moment of the scene, set in ${r.place}.`
      : `A single ${ratio} frame from a retro 8-bit pixel art animation: the last moment of the same scene as ${r.earlier}, set in ${r.place}.`,
    `References:\n${r.key}`,
    r.fill(body),
    start ? `This frame opens the following shot, caught just before its action begins: ${r.fill(shot)}`
      : `This frame closes the following shot in a settled, held pose after its action: ${r.fill(shot)}`,
    ...shown.map(({ c, i, tag }) => `${tag} looks exactly like the model sheet: same face, hair, outfit and colours. Keep visible: ${c.anchor}. ${tag} ${side(plan, i)}.`),
    shown.length ? 'Show no other characters.' : 'Show no characters in this frame.',
    `If ${r.object} appears, keep its exact shape and colours and keep it fully inside the frame.`,
    `Light: ${plan.place.light}`,
    !start ? `Same pixel background, light and style as ${r.earlier}, except for the changes listed.`
      : scene.join === 'continue' ? `The same moment as ${r.earlier}, seen from a new angle. Keep positions, props and light as in ${r.earlier}.` : '',
    'Keep faces and key action away from the top tenth and bottom fifth of the frame. No text, no speech bubbles, no logos, no borders. Not a model sheet: a single scene frame.',
    pixelStyle(ratio),
  ].filter(Boolean).join('\n');
}

const FORMATS = { story: 'short story', acting: 'acting scene', product: 'product showcase', take: 'continuous take' };

export function videoPrompt(plan: PixelPlan, scene: PixelScene, cuts: number[], ratio: Ratio) {
  const total = cuts.at(-1)!, count = scene.shots.length, take = scene.format === 'take';
  const body = [scene.start, scene.end, ...scene.shots.map(s => s.visual)].join(' ');
  const cast = castIn(plan, body, true);
  return [
    `${total}-second retro 8-bit pixel art ${FORMATS[scene.format]}, ${take ? 'one continuous shot, no cuts' : `${count} shots, hard cuts on the named seconds`}, ${ratio}.`,
    `START FRAME: The start frame is the first image of ${take ? 'Beat' : 'Shot'} 1: ${scene.start}`,
    `END FRAME: The end frame is the last image of ${take ? 'Beat' : 'Shot'} ${count}: ${scene.end} The final shot settles into it and holds it for the last second.`,
    `SCENE CONTEXT: ${scene.context}`,
    `CHARACTERS: ${cast.map(({ c, i }) => `${c.name.toUpperCase()}: ${c.look} Signature detail that never changes: ${c.anchor}. ${c.name} ${side(plan, i)}.`).join(' ')} Exactly as in the start and end frames.`,
    `LOCATION MAP: ${plan.place.name}. ${plan.place.layout} Key object, ${plan.object.name}: ${plan.object.look}`,
    `OPTICS: ${SHAPE[ratio]} framing, flat 2D view with no lens depth. Key action stays clear of the top tenth and bottom fifth. Close-ups are redrawn larger at the same pixel size.`,
    `CAMERA LIFE: ${take ? 'One steady stepped scroll or zoom that travels from the start frame to the end frame.' : 'Mostly locked shots with an occasional stepped scroll or zoom.'} The camera never crosses to the other side of the characters.`,
    `SHOTS:\n${scene.shots.map((s, i) => `${take ? 'BEAT' : 'SHOT'} ${i + 1} (${clock(cuts[i]!)}-${clock(cuts[i + 1]!)}) ${s.visual}`).join('\n')}`,
    'PHYSICS: Objects move, fall and land in stepped frames with clear weight. Mechanisms move one step at a time.',
    `LIGHTING: ${plan.place.light}`,
    `AUDIO: Retro 8-bit sound effects only. ${scene.sound} No dialogue. No narration. No music.`,
    `STYLE: ${pixelStyle(ratio)}`,
    `QUALITY: Stable faces, hair and outfits from the start frame to the end frame. Consistent screen direction. Every action readable. Pixels stay crisp and square in every frame, with no smoothing or 3D look. ${plan.object.name} keeps exactly the same shape and colours in every shot.`,
    `POSITIVE CONSTRAINTS: No subtitles, no speech bubbles, no logos, no text on screen. All characters and designs are original. Only the listed characters exist. Nobody speaks.${take ? ' No cuts.' : ''}`,
  ].join('\n\n');
}

export const musicPrompt = (plan: PixelPlan, seconds: number) =>
  `An original ${seconds}-second instrumental 8-bit retro video game chiptune for background use under narration. Mood: ${plan.music} Authentic four-channel console sound: square-wave lead, pulse-wave arpeggios, triangle-wave bass and soft noise-channel drums. Starts immediately with no long intro, keeps steady energy and a light, uncluttered mix, and ends cleanly. No vocals, no choir, no modern synths, no orchestral instruments.`;
