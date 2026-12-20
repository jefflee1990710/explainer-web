import type { CharacterOutfitImage } from '@/model/character';
import { characterOutfitPort } from '@/service/canvas/core/character-node';
import { CHARACTER_BLUEPRINT_REFERENCE_CAP } from '@/service/canvas/core/character-blueprint';
import { assertAllowedCanvasMediaUrl } from '@/service/canvas/execution/media-url-guard';
import { DEFAULT_SITE_URL } from '@/util/app-url';

// Reserve the portrait and standing anchors before charging a character edit.
export function validatedOutfitImages(images: CharacterOutfitImage[] = []) {
  if (!Array.isArray(images)) throw new Error('無效的穿搭參考圖');
  const result: CharacterOutfitImage[] = [];
  for (const { handle, url } of images) {
    const port = characterOutfitPort(handle);
    if (!port || typeof url !== 'string' || url.length > 4096) throw new Error('無效的穿搭參考圖');
    const builtIn = /^\/character-looks\/[\w-]+\.webp(?:\?v=\d+)?$/.test(url);
    if (!builtIn) assertAllowedCanvasMediaUrl(url);
    const address = builtIn ? new URL(url, DEFAULT_SITE_URL).href : url.trim();
    if (result.some(item => item.handle === handle && item.url === address)) continue;
    if (result.filter(item => item.handle === handle).length >= port.maxConnections ||
        new Set([...result.map(item => item.url), address]).size > CHARACTER_BLUEPRINT_REFERENCE_CAP - 2) {
      throw new Error('穿搭參考圖超過上限，請減少至 6 張並檢查各部位的連線');
    }
    result.push({ handle, url: address });
  }
  return result;
}

// Number images only after deduplication, matching the actual provider payload.
export function outfitReferencePlan(anchors: string[], photos: string[], images: CharacterOutfitImage[] = [], portrait = false) {
  const pieces = images.filter(({handle}) => !portrait || (handle !== 'pants' && handle !== 'shoes'));
  const garments = [...new Set(pieces.map(item => item.url))];
  const base = [...new Set(anchors)];
  const available = CHARACTER_BLUEPRINT_REFERENCE_CAP - new Set([...base, ...garments]).size;
  if (available < 0) throw new Error('穿搭參考圖超過上限');
  const identity = [...new Set(photos)].filter(url => !base.includes(url) && !garments.includes(url)).slice(0, available);
  const urls = [...new Set([...base, ...identity, ...garments])];
  const slots = pieces.map(({handle,url}) => `${urls.indexOf(url) + 1}: ${handle === 'looks' ? 'full outfit' : handle}`);
  const guide = slots.length ? `Wardrobe references (${slots.join('; ')}). Copy only the assigned items, not the wearer's identity, background or pose. Override previous clothing for those slots. Match cut, fabric, colour, pattern and print placement exactly; keep back prints on the back. Keep the requested framing.` : '';
  return { urls, photoCount: identity.length, identityCount: base.length + identity.length, guide };
}
