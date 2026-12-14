import sharp from "sharp";
import { brandSnapshot, type Brand } from "@/model/canvas-brand";
import { canvasRole } from "./sharing/access";

export function brandScope(
  uid: string,
  canvas: string | null,
  project?: Parameters<typeof canvasRole>[0],
) {
  if (!uid) throw Error("Sign in required");
  if (canvas === null) return `personal:${uid}`;
  if (!canvasRole(project, uid)) throw Error("Canvas unavailable");
  return `team:${canvas}`;
}

export async function prepareBrand(input: Brand, includeLogo: boolean) {
  const kit = brandSnapshot(input, includeLogo);
  if (!kit.logo) return kit;
  // Check binary signatures before decoding so even disguised vector input is rejected.
  const [prefix, data] = kit.logo.split(",");
  const bytes = Buffer.from(data, "base64");
  const valid =
    (prefix === "data:image/png;base64" &&
      bytes.subarray(0, 8).toString("hex") === "89504e470d0a1a0a") ||
    (prefix === "data:image/jpeg;base64" &&
      bytes.subarray(0, 3).toString("hex") === "ffd8ff") ||
    (prefix === "data:image/webp;base64" &&
      bytes.toString("latin1", 0, 4) === "RIFF" &&
      bytes.toString("latin1", 8, 12) === "WEBP");
  if (!valid || bytes.length > 2 * 1024 * 1024) throw Error("Invalid logo");
  const png = await sharp(bytes, { limitInputPixels: 16_000_000 })
    .rotate()
    .resize(640, 640, { fit: "inside", withoutEnlargement: true })
    .png()
    .toBuffer();
  return { ...kit, logo: `data:image/png;base64,${png.toString("base64")}` };
}
