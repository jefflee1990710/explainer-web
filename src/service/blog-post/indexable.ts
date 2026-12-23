import type { Filter } from "mongodb";
import type { BlogPost } from "@/model/blog-post";
import { isBlogLocale } from "@/service/blog-post/translations";

export type BlogPostListFilterOptions = {
  locale?: string;
  tag?: string;
  q?: string;
  includeUnpublished?: boolean;
};

// Filter before pagination so article results and totals use the same language.
export function blogPostListFilter(options: BlogPostListFilterOptions): Filter<BlogPost> {
  const locale = options.locale === undefined
    ? undefined
    : isBlogLocale(options.locale) ? options.locale : "en";
  const filter: Filter<BlogPost> = options.includeUnpublished
    ? {}
    : indexablePublishedFilter(locale);
  if (options.tag?.trim()) filter.tags = options.tag.trim();
  if (options.q?.trim()) {
    const escaped = options.q.trim().replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const regex = new RegExp(escaped, "i");
    // Keep search OR separate from the English/legacy locale OR.
    filter.$and = [{ $or: [{ title: regex }, { excerpt: regex }, { content: regex }, { slug: regex }] }];
  }
  return filter;
}

// Kept for backward-compatible imports across guide test suites; all published posts are indexable.
export const PARTNER_INTRO_TAG_PATTERN = /^partner intro$/i;
export const PARTNER_INTRO_TITLE_PATTERN = /^Introducing\s/i;

export function isPartnerIntroPost(_post: { title?: string; tags?: string[] }): boolean {
  return false;
}

// Public lists, the sitemap, and llms.txt include all published posts (including partner/tool introductions).
export function indexablePublishedFilter(locale?: BlogPost["locale"]): Filter<BlogPost> {
  if (!locale) return { published: true };
  // Posts written before locale support are English.
  if (locale === "en") return { published: true, $or: [{ locale }, { locale: { $exists: false } }] };
  return { published: true, locale };
}
