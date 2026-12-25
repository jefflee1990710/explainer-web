import { en } from './guides-en';
import { tw } from './guides-tw';
import { cn } from './guides-cn';

export type CommerceGuide = {
  title: string;
  description: string;
  keyword: string;
  intro: string;
  example: string;
  steps: string[];
  faq: { q: string; a: string }[];
  tips: string[];
  related: number[];
};

// Keep recommendations tied to the original 1-based studio template numbers across locales.
const related = [
  [2, 8, 12], [1, 8, 12], [7, 9, 4], [3, 10, 11],
  [3, 4, 11], [3, 4, 10], [3, 9, 10], [1, 2, 12],
  [7, 3, 4], [4, 7, 11], [3, 5, 10], [2, 8, 1],
];
const guides = { en, 'zh-TW': tw, 'zh-CN': cn };

export function commerceGuide(index: number, lang: 'en' | 'zh-TW' | 'zh-CN'): CommerceGuide {
  if (!Number.isInteger(index) || index < 1 || index > related.length) {
    throw new RangeError('Expected a commerce template number from 1 to 12');
  }
  return { ...guides[lang][index - 1], related: [...related[index - 1]] };
}
