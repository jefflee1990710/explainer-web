import type { LocaleId } from "@/util/i18n/locales";
import type { Messages } from "@/util/i18n/messages/types";
import { de } from "@/util/i18n/messages/de";
import { en } from "@/util/i18n/messages/en";
import { es } from "@/util/i18n/messages/es";
import { fr } from "@/util/i18n/messages/fr";
import { id } from "@/util/i18n/messages/id";
import { ja } from "@/util/i18n/messages/ja";
import { ko } from "@/util/i18n/messages/ko";
import { mergeMessages } from "@/util/i18n/messages/merge";
import { applyDirectorLocale } from "@/util/i18n/messages/director-locale";
import { pt } from "@/util/i18n/messages/pt";
import { ru } from "@/util/i18n/messages/ru";
import { zhHans } from "@/util/i18n/messages/zh-Hans";
import { zhHant } from "@/util/i18n/messages/zh-Hant";

const LOCALE_OVERRIDES: Record<LocaleId, Partial<Messages>> = {
  en,
  "zh-Hant": zhHant,
  "zh-Hans": zhHans,
  ja,
  ko,
  es,
  fr,
  de,
  pt,
  ru,
  id,
};

export function getMessages(locale: LocaleId): Messages {
  const override = LOCALE_OVERRIDES[locale] ?? en;
  const merged = locale === "en" ? en : mergeMessages(en, override);
  // Keep the brand slogan in English while localizing the surrounding copy.
  if (locale !== "en") {
    merged.meta = { ...merged.meta, title: en.meta.title };
    merged.landing = { ...merged.landing, hero: { ...merged.landing.hero, title: en.landing.hero.title } };
  }
  return applyDirectorLocale(locale, merged);
}

export { en };
