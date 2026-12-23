import sharp from 'sharp';

// Input is the validated near-white PNG from normalizeDepth, not arbitrary RGB.
export async function depthToNormals(depth: Buffer): Promise<Buffer> {
  const { data, info: { width, height } } = await sharp(depth, { limitInputPixels: 32_000_000 })
    .greyscale().blur(0.8).raw().toBuffer({ resolveWithObject: true });
  const rgb = Buffer.allocUnsafe(width * height * 3);
  // Relative relief is 10% of the shorter side. Compensate for pixel spacing across sizes.
  const relief = Math.min(width, height) * 0.1 / 255;
  for (let y = 0; y < height; y++) {
    const top = Math.max(0, y - 1), bottom = Math.min(height - 1, y + 1);
    for (let x = 0; x < width; x++) {
      const left = Math.max(0, x - 1), right = Math.min(width - 1, x + 1);
      // OpenGL: X right, Y up (image rows run down), Z toward the viewer.
      const nx = (data[y * width + left] - data[y * width + right]) * relief / (right - left || 1);
      const ny = (data[bottom * width + x] - data[top * width + x]) * relief / (bottom - top || 1);
      const scale = 127.5 / Math.sqrt(1 + nx * nx + ny * ny);
      const i = (y * width + x) * 3;
      rgb[i] = Math.round(127.5 + nx * scale);
      rgb[i + 1] = Math.round(127.5 + ny * scale);
      rgb[i + 2] = Math.round(127.5 + scale);
    }
  }
  return sharp(rgb, { raw: { width, height, channels: 3 } }).png().toBuffer();
}

// Recompute the exact inference rectangle from the frozen EXIF-oriented dimensions.
function normalFrame(width: number, height: number) {
  if (!Number.isSafeInteger(width) || !Number.isSafeInteger(height) || width < 1 || height < 1 || width * height > 32_000_000) {
    throw Error('Invalid normal dimensions');
  }
  const scale = Math.min(1, 2048 / Math.max(width, height));
  const w = Math.max(1, Math.round(width * scale));
  const h = Math.max(1, Math.round(height * scale));
  const round = (n: number) => Math.ceil(n / 16) * 16;
  const imageSize = { width: round(Math.max(w, h / 16)), height: round(Math.max(h, w / 16)) };
  const left = Math.floor((imageSize.width - w) / 2);
  const top = Math.floor((imageSize.height - h) / 2);
  return { imageSize, content: { width: w, height: h, left, top } };
}

export async function prepareNormalSource(source: { png: Buffer; width: number; height: number }) {
  const { imageSize, content: { width, height, top, left } } = normalFrame(source.width, source.height);
  // Extend edge pixels rather than cropping the subject or stretching to a preset.
  const png = await sharp(source.png).timeout({ seconds: 8 }).resize(width, height, { fit: 'fill' })
    .extend({ top, left, bottom: imageSize.height - height - top, right: imageSize.width - width - left, extendWith: 'copy' })
    .png().toBuffer();
  return { png, imageSize };
}

export async function alignNormals(png: Buffer, width: number, height: number) {
  const { imageSize, content } = normalFrame(width, height);
  const image = sharp(png, { limitInputPixels: 2048 * 2048, ignoreIcc: true });
  const meta = await image.metadata();
  if (meta.format !== 'png' || (meta.pages ?? 1) !== 1 || (meta.orientation ?? 1) !== 1 || meta.channels < 3 ||
      meta.width !== imageSize.width || meta.height !== imageSize.height) throw Error('Invalid normal frame');
  // A flat coloured plane is valid; a grayscale depth response or transparency is not.
  const rgba = await image.timeout({ seconds: 8 }).extract(content).ensureAlpha().raw().toBuffer();
  let colour = false;
  for (let i = 0; i < rgba.length; i += 4) {
    if (rgba[i + 3] !== 255) throw Error('Transparent normal map');
    colour ||= rgba[i] !== rgba[i + 1] || rgba[i] !== rgba[i + 2];
  }
  if (!colour) throw Error('Grayscale normal map');
  return sharp(rgba, { raw: { width: content.width, height: content.height, channels: 4 } })
    .timeout({ seconds: 8 }).removeAlpha().resize(width, height, { fit: 'fill' }).png().toBuffer();
}
