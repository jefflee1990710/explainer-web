import type { LocaleId } from "@/util/i18n/locales";

// Keep paid actions identifiable without displaying the generation quote.
export const paidLabel: Record<LocaleId, string> = {
  en: "Paid",
  "zh-Hant": "付費",
  "zh-Hans": "付费",
  ja: "有料",
  ko: "유료",
  es: "De pago",
  fr: "Payant",
  de: "Kostenpflichtig",
  pt: "Pago",
  ru: "Платно",
  id: "Berbayar",
};

export function generationNotice(locale: LocaleId) {
  if (locale === "zh-Hant") return "生成會扣除點數";
  if (locale === "zh-Hans") return "生成会扣除点数";
  return "Generation uses credits";
}
