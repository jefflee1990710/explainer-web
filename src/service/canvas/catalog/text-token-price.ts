// Supplier USD per million tokens. Gemini: https://ai.google.dev/gemini-api/docs/pricing
import type { CanvasTextTokenRates } from "@/model/canvas";
import { MODEL_MARKUP } from "@/service/billing/pricing-policy";
import { addUsd, mulUsd, roundUsd4 } from "@/service/billing/usd";

export const CANVAS_TEXT_PRICE_MARKUP = MODEL_MARKUP;
export type TextTokenRates = CanvasTextTokenRates;

type PublishedTokenRate = {
  inputPerMillion: number;
  outputPerMillion: number;
  longContext?: { aboveInputTokens: number; inputMultiplier: number; outputMultiplier: number };
};

// Verified per model at https://argolink.io/en/models/{id} on 2026-12-17.
// The threshold includes cached prompt tokens and reprices the entire request.
const GPT_LONG = { aboveInputTokens: 272_000, inputMultiplier: 2, outputMultiplier: 1.5 };
const HAIKU_LONG = { aboveInputTokens: 100_000, inputMultiplier: 5, outputMultiplier: 5 };

type RateWindow = PublishedTokenRate & { untilMs: number };

// Paid tier through the last instant before the next published rate.
const GEMINI_FLASH_WINDOWS: RateWindow[] = [
  { untilMs: Date.UTC(2027, 0, 1), inputPerMillion: 0.75, outputPerMillion: 3.75 },
  { untilMs: Number.POSITIVE_INFINITY, inputPerMillion: 1.5, outputPerMillion: 7.5 },
];

const GEMINI_ARGON_WINDOWS: RateWindow[] = [
  { untilMs: Date.UTC(2026, 11, 1), inputPerMillion: 2, outputPerMillion: 10 },
  { untilMs: Number.POSITIVE_INFINITY, inputPerMillion: 4, outputPerMillion: 20 },
];

// Gemini 4 Carbon uses the same published intro window as Argon.
const GEMINI_CARBON_WINDOWS = GEMINI_ARGON_WINDOWS;

// Flat Gemini text rates with no published cutoff on the 2026-11-27 price page.
const GEMINI_FLAT_RATES: Record<string, PublishedTokenRate> = {
  "gemini-4-neon": { inputPerMillion: 3, outputPerMillion: 15 },
  "gemini-4-hydrogen": { inputPerMillion: 1.5, outputPerMillion: 7.5 },
  "gemini-3.5-flash-lite": { inputPerMillion: 0.3, outputPerMillion: 2.5 },
  "gemini-3.1-flash-lite": { inputPerMillion: 0.25, outputPerMillion: 1.5 },
  "gemini-3-flash-preview": { inputPerMillion: 0.5, outputPerMillion: 3 },
  "gemini-2.5-flash-lite": { inputPerMillion: 0.1, outputPerMillion: 0.4 },
};

// ArgoLink chat models. These figures are ArgoLink's rate, not a pre-marked user price.
const ARGOLINK_TEXT_RATES: Record<string, PublishedTokenRate> = {
  "claude-opus-5": { inputPerMillion: 1.75, outputPerMillion: 8.75 },
  "claude-opus-5-5": { inputPerMillion: 1.4, outputPerMillion: 7 },
  "claude-opus-4-8": { inputPerMillion: 1.75, outputPerMillion: 8.75 },
  "claude-fable-5-2": { inputPerMillion: 2.8, outputPerMillion: 14 },
  "claude-fable-5-1": { inputPerMillion: 3.5, outputPerMillion: 17.5 },
  "claude-fable-5": { inputPerMillion: 3.5, outputPerMillion: 17.5 },
  "claude-sonnet-5": { inputPerMillion: 0.7, outputPerMillion: 3.5 },
  "claude-sonnet-5-5": { inputPerMillion: 0.7, outputPerMillion: 3.5 },
  "claude-haiku-5-5": { inputPerMillion: 0.035, outputPerMillion: 0.175, longContext: HAIKU_LONG },
  "gpt-6-astra": { inputPerMillion: 2.3, outputPerMillion: 11.5, longContext: GPT_LONG },
  "gpt-6.2-astra": { inputPerMillion: 2, outputPerMillion: 10, longContext: GPT_LONG },
  "gpt-6.3-astra": { inputPerMillion: 2, outputPerMillion: 10, longContext: GPT_LONG },
  "gpt-6.2-sol": { inputPerMillion: 0.5, outputPerMillion: 2.5, longContext: GPT_LONG },
  "gpt-6-sol": { inputPerMillion: 0.46, outputPerMillion: 2.3, longContext: GPT_LONG },
  "gpt-6.1-sol": { inputPerMillion: 0.46, outputPerMillion: 2.3, longContext: GPT_LONG },
  "gpt-6.1-terra": { inputPerMillion: 0.23, outputPerMillion: 1.15, longContext: GPT_LONG },
  // Legacy GPT-5 pages now redirect to the general catalog. Retain prior flat rates.
  "gpt-5.6-sol": { inputPerMillion: 0.92, outputPerMillion: 4.6 },
  "gpt-5.6-terra": { inputPerMillion: 0.46, outputPerMillion: 2.76 },
  "gpt-5.5": { inputPerMillion: 1.15, outputPerMillion: 6.9 },
};

const GEMINI_WINDOWS: Record<string, RateWindow[]> = {
  "gemini-3.8-flash": GEMINI_FLASH_WINDOWS,
  "gemini-3.6-flash": GEMINI_FLASH_WINDOWS,
  "gemini-4-argon": GEMINI_ARGON_WINDOWS,
  "gemini-4-carbon": GEMINI_CARBON_WINDOWS,
};

export function canvasTextModelBareId(modelId: string): string {
  return modelId.replace(/^(google:|argolink:)/, "");
}

export function isArgolinkCanvasTextModel(modelId: string): boolean {
  return Object.hasOwn(ARGOLINK_TEXT_RATES, canvasTextModelBareId(modelId));
}

function tokenRates(provider: PublishedTokenRate, markup: number): TextTokenRates {
  const tier = provider.longContext;
  const rates: TextTokenRates = {
    inputUsdPerMillion: mulUsd(provider.inputPerMillion, markup),
    outputUsdPerMillion: mulUsd(provider.outputPerMillion, markup),
  };
  if (tier) {
    rates.longContext = {
      inputUsdPerMillion: mulUsd(provider.inputPerMillion * tier.inputMultiplier, markup),
      outputUsdPerMillion: mulUsd(provider.outputPerMillion * tier.outputMultiplier, markup),
      aboveInputTokens: tier.aboveInputTokens,
    };
  }
  return rates;
}

export function markedUpTokenRates(provider: PublishedTokenRate): TextTokenRates {
  return tokenRates(provider, MODEL_MARKUP);
}

function providerRate(modelId: string, asOf: Date): PublishedTokenRate {
  const bare = canvasTextModelBareId(modelId);
  const argolink = ARGOLINK_TEXT_RATES[bare];
  if (argolink) return argolink;
  const flat = GEMINI_FLAT_RATES[bare];
  if (flat) return flat;
  const windows = GEMINI_WINDOWS[bare];
  if (!windows) throw new Error(`沒有這個文字模型的 token 價錢：${bare}`);
  const at = asOf.getTime();
  return windows.find((window) => at < window.untilMs) ?? windows[windows.length - 1]!;
}

// User price per million tokens for one canvas text model.
export function canvasTextUserRates(modelId: string, asOf: Date = new Date()): TextTokenRates {
  return markedUpTokenRates(providerRate(modelId, asOf));
}

// Provider price per million tokens, before the canvas markup.
export function canvasTextProviderRates(modelId: string, asOf: Date = new Date()): TextTokenRates {
  return tokenRates(providerRate(modelId, asOf), 1);
}

export type TextTokenUsage = {
  inputTokens: number;
  outputTokens: number;
};

function tokenCount(value: number): number {
  if (!Number.isFinite(value) || value <= 0) return 0;
  return Math.floor(value);
}

// USD for one run: (tokens / 1,000,000) × the user rate, rounded to $0.0001 on each side.
export function textTokenCostUsd(rates: TextTokenRates, usage: TextTokenUsage): number {
  const tokens = tokenCount(usage.inputTokens);
  const tier = rates.longContext && tokens > rates.longContext.aboveInputTokens ? rates.longContext : rates;
  const input = mulUsd(tier.inputUsdPerMillion, tokens / 1_000_000);
  const output = mulUsd(tier.outputUsdPerMillion, tokenCount(usage.outputTokens) / 1_000_000);
  return addUsd(input, output);
}

// Per-writer Run Flow ceiling. Actual metered usage settles below it or fails without a debit.
export function textCeiling(modelId: string, prompt = '') {
  return textTokenCostUsd(canvasTextUserRates(modelId), {
    inputTokens: Math.max(16384, new TextEncoder().encode(prompt).length + 4096), outputTokens: 8192,
  });
}

// Rate label for the model picker. Keeps sub-cent precision that formatUsd would round away.
export function formatTokenUsd(amount: number): string {
  const abs = Math.abs(roundUsd4(amount));
  const body = abs.toFixed(4).replace(/0+$/, "").replace(/\.$/, "");
  return `$${body || "0"}`;
}

export function formatTextTokenRate(rates: TextTokenRates, isZh: boolean): string {
  const input = formatTokenUsd(rates.inputUsdPerMillion);
  const output = formatTokenUsd(rates.outputUsdPerMillion);
  const base = isZh
    ? `${input}/百萬輸入 · ${output}/百萬輸出`
    : `${input}/1M in · ${output}/1M out`;
  if (!rates.longContext) return base;
  const threshold = `${rates.longContext.aboveInputTokens / 1000}K`;
  const long = formatTextTokenRate(rates.longContext, isZh);
  return isZh
    ? `${base} · 輸入超過 ${threshold} tokens 時整筆按 ${long}`
    : `${base} · >${threshold} input tokens (whole request): ${long}`;
}
