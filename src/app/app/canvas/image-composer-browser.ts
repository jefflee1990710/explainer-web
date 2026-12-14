import type { Brand, Poster } from "./image-composer-model";

export type Draft = { doc: Poster; selected: string };
export type Assets = Map<string, HTMLImageElement>;

// Keep brand assets project-local and drafts separate for each source URL.
export async function composerStore(project: string, url: string) {
  const db = await new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open("scro-image-composer", 1);
    request.onupgradeneeded = () => request.result.createObjectStore("drafts");
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
  const key = [project, url];
  const tx = db.transaction("drafts");
  const store = tx.objectStore("drafts");
  const draft = store.get(key);
  const kit = store.get(project);
  await new Promise<void>((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onabort = () => {
      db.close();
      reject(tx.error);
    };
  });
  return {
    draft: draft.result as Draft | undefined,
    brand: kit.result as Brand | undefined,
    close: () => db.close(),
    save: (value: Draft, brand?: Brand) =>
      new Promise<void>((resolve, reject) => {
        const write = db.transaction("drafts", "readwrite");
        write.oncomplete = () => resolve();
        write.onabort = () => reject(write.error);
        write.objectStore("drafts").put(value, key);
        if (brand) write.objectStore("drafts").put(brand, project);
      }),
  };
}

export async function loadImage(src: string) {
  const image = new Image();
  image.crossOrigin = "anonymous";
  image.src = src;
  await image.decode();
  return image;
}

export async function readLocalImage(file: File) {
  if (!/^image\/(png|jpeg|webp)$/.test(file.type) || file.size > 12 * 1024 * 1024) {
    throw new Error("Choose a PNG, JPEG or WebP up to 12 MB.");
  }
  const src = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(file);
  });
  const image = await loadImage(src);
  return { image, src };
}

// Erase only the selected image on an isolated surface, preserving lower layers.
export function paint(
  canvas: HTMLCanvasElement,
  scratch: HTMLCanvasElement,
  doc: Poster,
  assets: Assets,
) {
  const ctx = canvas.getContext("2d")!;
  ctx.clearRect(0, 0, doc.width, doc.height);
  for (const layer of doc.layers) {
    if (layer.hidden) continue;
    const { x, y, w, h } = layer;
    ctx.save();
    ctx.globalAlpha = layer.opacity;
    if (layer.kind === "image") {
      const image = assets.get(layer.src ?? "source")!;
      if (layer.strokes.length === 0) ctx.drawImage(image, x, y, w, h);
      else {
        if (scratch.width !== doc.width || scratch.height !== doc.height) {
          scratch.width = doc.width;
          scratch.height = doc.height;
        }
        const buffer = scratch.getContext("2d")!;
        buffer.clearRect(0, 0, doc.width, doc.height);
        buffer.save();
        buffer.drawImage(image, x, y, w, h);
        buffer.globalCompositeOperation = "destination-out";
        buffer.lineCap = buffer.lineJoin = "round";
        for (const stroke of layer.strokes) {
          buffer.lineWidth = stroke.width * w;
          buffer.beginPath();
          const [a, b] = stroke.points[0];
          // A tap has no line segment, so draw its brush footprint explicitly.
          if (stroke.points.length === 1) {
            buffer.arc(x + a * w, y + b * h, buffer.lineWidth / 2, 0, Math.PI * 2);
            buffer.fill();
            continue;
          }
          buffer.moveTo(x + a * w, y + b * h);
          for (const [px, py] of stroke.points) buffer.lineTo(x + px * w, y + py * h);
          buffer.stroke();
        }
        buffer.restore();
        ctx.drawImage(scratch, 0, 0);
      }
    } else if (layer.kind === "shape") {
      ctx.fillStyle = layer.color;
      if (layer.ellipse) {
        ctx.beginPath();
        ctx.ellipse(x + w / 2, y + h / 2, w / 2, h / 2, 0, 0, Math.PI * 2);
        ctx.fill();
      } else ctx.fillRect(x, y, w, h);
    } else {
      ctx.fillStyle = layer.color;
      ctx.textBaseline = "top";
      ctx.textAlign = layer.align;
      const lines = layer.text.split("\n");
      const size = Math.min(layer.size, h / (1.2 * lines.length));
      ctx.font = `${layer.bold ? 700 : 400} ${size}px ${layer.font}`;
      const left = x + (layer.align === "left" ? 0 : layer.align === "center" ? w / 2 : w);
      lines.forEach((line, i) => ctx.fillText(line, left, y + i * size * 1.2, w));
    }
    ctx.restore();
  }
}

export async function exportImage(canvas: HTMLCanvasElement, mime: string) {
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, mime, 0.95));
  if (!blob) throw new Error("Could not encode this image.");
  return new File([blob], `scro-${canvas.width}x${canvas.height}.${blob.type.split("/")[1]}`, {
    type: blob.type,
  });
}
