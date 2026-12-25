import { localePath, absolutePublicUrl } from '@/util/seo/public-metadata';

export const commerceLocales = ['en', 'zh-Hant', 'zh-Hans'] as const;
export type CommerceLocale = typeof commerceLocales[number];
export function commerceLocale(value: unknown): CommerceLocale {
  return value === 'zh-Hant' || value === 'zh-Hans' ? value : 'en';
}
export function guideLanguage(locale: CommerceLocale) {
  return locale === 'zh-Hant' ? 'zh-TW' : locale === 'zh-Hans' ? 'zh-CN' : 'en';
}

// Keep editorial URLs stable even if a creator renames a listing. Never read a private graph here.
export const commerceTemplates = [
  ['6b2def92b37c65c69768ef23', 'flat-lay-to-fashion-model'],
  ['6b2def92b37c65c69768ef22', 'one-outfit-four-poses'],
  ['6b2def92b37c65c69768ef21', 'ai-product-photography-studio'],
  ['6b2def92b37c65c69768ef20', 'four-product-ad-creatives'],
  ['6b2def92b37c65c69768ef1f', 'luxury-perfume-photography'],
  ['6b2def92b37c65c69768ef1e', 'restaurant-food-photography'],
  ['6b2def92b37c65c69768ef1d', 'seven-image-product-listing'],
  ['6b2def91b37c65c69768ef1c', 'fashion-product-listing'],
  ['6b2def91b37c65c69768ef1b', 'shopify-product-page-kit'],
  ['6b2def91b37c65c69768ef1a', 'ugc-product-photography'],
  ['6b2def91b37c65c69768ef19', 'product-photo-to-commercial'],
  ['6b2def91b37c65c69768ef18', 'fashion-model-to-runway-video'],
].map(([id, slug], i) => ({ id, slug, index: i + 1 }));

export function guidePath(slug: string, locale: CommerceLocale) {
  return localePath(`/canvas-plaza/${slug}`, locale);
}
export function guideAlternates(site: string, slug: string) {
  return Object.fromEntries([...commerceLocales, 'x-default'].map(code =>
    [code, absolutePublicUrl(site, guidePath(slug, commerceLocale(code)))]));
}
