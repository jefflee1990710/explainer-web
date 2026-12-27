import type { Metadata } from "next";
import { PolicyLayout } from "@/presentation/components/legal/policy-layout";
import { TrialClaim } from "./trial-claim";
import { trialHostnames } from '@/service/billing/trial-turnstile';
import { getRequestLocale } from "@/util/i18n/request-locale";

export const metadata: Metadata = { title: "Free Trial | Scro", description: "Claim US$1 in free Scro credits with no expiry or contest requirement." };

export default async function FreeTrialPage() {
  const locale = await getRequestLocale();
  const isZh = locale === "zh-Hant";
  // Only show the claim widget when the server can accept requests.
  const configured = Boolean(process.env.TRIAL_START_AT && Date.parse(process.env.TRIAL_START_AT) <= +new Date()
    && trialHostnames().length && process.env.TRIAL_HASH_SALT && process.env.TURNSTILE_SECRET_KEY && process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY);
  const copy = isZh ? {
    eyebrow: "SCRO / 免費試用", title: "免費領取 US$1 創作額度", intro: "符合資格的新舊帳戶完成電郵驗證後均可免費領取一次，額度併入一般餘額且無到期日，不參賽也可使用。毋須信用卡。按香港時間每日限 20 名，總額上限 US$20。", example: "範例流程：在 Canvas 建立一張 Seedream 5.5 視覺 → 以 Muse Video 2 動畫化 → 預覽並確認付費執行。", facts: ["一般額度，無到期日", "每日 20 次／US$20 上限", "風險檢查與不可轉讓"], unavailable: "試用尚未開放，請稍後再回來。"
  } : {
    eyebrow: "SCRO / FREE TRIAL", title: "Get US$1 in free credits", intro: "Eligible accounts, new or existing, can claim free credits once after email verification. Credits are added to your regular balance with no expiry, whether or not you enter the challenge. No card required. Limited to 20 claims per Hong Kong day, with a US$20 daily cap.", example: "Example workflow: create a Seedream 5.5 visual in Canvas → animate it with Muse Video 2 → preview and confirm any paid run.", facts: ["Regular credits with no expiry", "20 claims / US$20 daily cap", "Risk checks; non-transferable"], unavailable: "The trial is not open yet. Please check back soon."
  };
  return <PolicyLayout><main className="bg-[#0d0e13] px-5 py-20 text-white md:px-10"><div className="mx-auto max-w-5xl"><p className="text-sm font-bold uppercase tracking-[0.24em] text-[#c6f24b]">{copy.eyebrow}</p><h1 className="mt-5 max-w-3xl font-display text-5xl font-bold md:text-7xl">{copy.title}</h1><p className="mt-7 max-w-2xl text-lg leading-8 text-white/70">{copy.intro}</p><p className="mt-5 max-w-2xl rounded-2xl border border-white/10 bg-white/[0.04] p-5 text-white/70">{copy.example}</p><div className="mt-9">{configured ? <TrialClaim isZh={isZh} /> : <p className="rounded-full border border-white/15 px-6 py-4 text-sm text-white/60">{copy.unavailable}</p>}</div><div className="mt-14 grid gap-4 text-sm text-white/60 md:grid-cols-3">{copy.facts.map((fact) => <p key={fact}>{fact}</p>)}</div></div></main></PolicyLayout>;
}
