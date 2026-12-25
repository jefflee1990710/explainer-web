import { readFile } from 'node:fs/promises';
import { join } from 'node:path';

export const alt = 'Scro — One Canvas. Infinite Reels.';
export const size = { width: 1200, height: 630 };
export const contentType = 'image/jpeg';

// Keep previously shared /opengraph-image links on the same artwork as the homepage.
export default async function OpenGraphImage() {
  const image = await readFile(join(process.cwd(), 'public/scro-one-canvas.jpg'));
  return new Response(new Uint8Array(image), { headers: { 'Content-Type': contentType } });
}
