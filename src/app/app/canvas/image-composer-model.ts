import type { Brand } from '@/model/canvas-brand';
export type { Brand } from '@/model/canvas-brand';
export { brandFonts as fonts } from '@/model/canvas-brand';

// Geometry uses output pixels. Mask points are relative to their image layer.
export type Point = [number, number];
export type Stroke = { width: number; points: Point[] };
export const defaultBrand: Brand = { font: "Arial", color: "#c6f24b", ink: "#10141c" };
export type Layer = {
  id: string;
  name: string;
  x: number;
  y: number;
  w: number;
  h: number;
  opacity: number;
  hidden?: boolean;
} & (
  | { kind: "image"; src?: string; strokes: Stroke[] }
  | {
      kind: "text";
      text: string;
      font: string;
      size: number;
      bold: boolean;
      color: string;
      align: "left" | "center" | "right";
    }
  | { kind: "shape"; color: string; ellipse: boolean }
);
export type Poster = { width: number; height: number; layers: Layer[] };

export function createPoster(w: number, h: number): Poster {
  const scale = Math.min(1, 4096 / Math.max(w, h));
  const width = Math.max(1, Math.round(w * scale));
  const height = Math.max(1, Math.round(h * scale));
  return {
    width,
    height,
    layers: [
      {
        kind: "image",
        name: "Original",
        id: "source",
        x: 0,
        y: 0,
        w: width,
        h: height,
        strokes: [],
        opacity: 1,
      },
    ],
  };
}

export function imageLayer(
  doc: Poster,
  name: string,
  src: string,
  width: number,
  height: number,
): Layer {
  const ratio = Math.min(doc.width / width, doc.height / height) * (name === "Logo" ? 0.22 : 0.5);
  const w = width * ratio,
    h = height * ratio;
  return {
    id: crypto.randomUUID(),
    name,
    kind: "image",
    src,
    strokes: [],
    opacity: 1,
    x: (doc.width - w) / 2,
    y: (doc.height - h) / 2,
    w,
    h,
  };
}

export function designLayer(doc: Poster, brand: Brand, kind: "text" | "shape"): Layer {
  const unit = Math.min(doc.width, doc.height);
  const box = {
    id: crypto.randomUUID(),
    x: doc.width * 0.1,
    y: doc.height * 0.4,
    w: doc.width * 0.8,
    h: unit * 0.2,
    opacity: 1,
  };
  return kind === "text"
    ? {
        ...box,
        kind,
        name: "Text",
        text: "Headline",
        font: brand.font,
        size: Math.max(1, Math.round(unit * 0.09)),
        bold: true,
        align: "left",
        color: brand.ink,
      }
    : { ...box, kind, name: "Shape", color: brand.color, ellipse: false };
}

export function addTemplate(doc: Poster, brand: Brand): Poster {
  const unit = Math.min(doc.width, doc.height);
  const y = doc.height - unit * 0.32;
  const title = designLayer(doc, brand, "text");
  const caption = designLayer(doc, brand, "text");
  if (title.kind !== "text" || caption.kind !== "text") return doc;
  return {
    ...doc,
    layers: [
      ...doc.layers,
      { ...designLayer(doc, brand, "shape"), x: 0, y, w: doc.width, h: unit * 0.32 },
      {
        ...caption,
        name: "Caption",
        text: "NEW COLLECTION   /   01",
        x: unit * 0.05,
        y: y + unit * 0.05,
        size: unit * 0.03,
        h: unit * 0.05,
      },
      {
        ...title,
        text: "Your headline",
        x: unit * 0.05,
        y: y + unit * 0.12,
        w: doc.width - unit * 0.1,
        h: unit * 0.16,
        size: unit * 0.11,
      },
    ],
  };
}

export function fitFormat(doc: Poster, width: number, height: number): Poster {
  const sx = width / doc.width,
    sy = height / doc.height;
  const layers = doc.layers.map((layer) => {
    const cover = layer.id === "source";
    // Compare fitted sizes, so repeated aspect changes do not compound zoom.
    const scale = cover
      ? Math.max(width / layer.w, height / layer.h) / Math.max(doc.width / layer.w, doc.height / layer.h)
      : Math.min(width, height) / Math.min(doc.width, doc.height);
    const w = layer.w * (layer.kind === "image" ? scale : sx);
    const h = layer.h * (layer.kind === "image" ? scale : sy);
    const box = {
      w,
      h,
      x: (layer.x + layer.w / 2) * sx - w / 2,
      y: (layer.y + layer.h / 2) * sy - h / 2,
    };
    return layer.kind === "text" ? { ...layer, ...box, size: layer.size * scale } : { ...layer, ...box };
  });
  return { width, height, layers };
}

export function hitLayer(doc: Poster, x: number, y: number) {
  return doc.layers
    .slice()
    .reverse()
    .find((l) => !l.hidden && x >= l.x && y >= l.y && x <= l.x + l.w && y <= l.y + l.h);
}

export function strokePoint(l: Layer, x: number, y: number): Point {
  return [(x - l.x) / l.w, (y - l.y) / l.h];
}

export function reorder(doc: Poster, id: string, delta: number) {
  const layers = [...doc.layers];
  const i = layers.findIndex((layer) => layer.id === id);
  if (i < 0 || !layers[i + delta]) return doc;
  [layers[i], layers[i + delta]] = [layers[i + delta], layers[i]];
  return { ...doc, layers };
}
