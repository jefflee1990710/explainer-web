"use client";

import Link from "next/link";
import { useI18n } from "@/presentation/components/i18n-provider";
import { canvasLaunchHref } from "@/presentation/components/canvas-launch-href";
import { BrandMark } from "@/presentation/components/brand-mark";

/** Partner directory listings (dofollow backlinks for free-listing verification). */
const DIRECTORY_LINKS = [
  { label: "Twelve Tools", href: "https://twelve.tools" },
  { label: "AI Toolz Dir", href: "https://aitoolzdir.com" },
  { label: "ToolDisk", href: "https://tooldisk.com" },
  { label: "Dang.ai", href: "https://dang.ai" },
  { label: "Turbo0", href: "https://turbo0.com" },
  { label: "ToolPilot", href: "https://toolpilot.ai" },
  { label: "Toolfio", href: "https://toolfio.com" },
  { label: "Tulimoa", href: "https://tulimoa.com" },
  { label: "Uno Directory", href: "https://uno.directory" },
  { label: "EarlyHunt", href: "https://earlyhunt.com" },
  { label: "DailyPings", href: "https://dailypings.com" },
  { label: "Startup Fame", href: "https://startupfa.me" },
  { label: "SaaSCity", href: "https://saascity.io" },
  { label: "IndieLaunch", href: "https://indielaunch.dev" },
] as const;

// Product navigation stays in the header; partner listings are available on demand.
const partnerLabels: Record<string, string> = {
  "zh-Hant": "合作目錄",
  "zh-Hans": "合作目录",
  ja: "掲載サイト",
  ko: "제휴 디렉터리",
};

export function SiteFooter({ signedIn = false }: { signedIn?: boolean }) {
  const { t, locale } = useI18n();
  const partnerLabel = partnerLabels[locale] ?? "Partner directories";

  return (
    <footer className="border-t border-white/10 bg-[#0a0c10] text-zinc-400">
      <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
        <div className="flex flex-col gap-5 py-7 md:flex-row md:items-center md:justify-between md:py-9">
          <div className="shrink-0 space-y-1">
            <BrandMark href={canvasLaunchHref(signedIn)} wordClassName="text-xl font-bold tracking-tight text-white" />
            <p className="text-sm">{t("landing.hero.title")}</p>
          </div>
          <nav className="grid grid-cols-2 gap-x-6 gap-y-2 text-sm text-zinc-300 sm:flex sm:flex-wrap md:justify-end [&_a]:inline-flex [&_a]:min-h-11 [&_a]:items-center [&_a]:transition-colors [&_a:hover]:text-[#c6f24b]">
            <Link href="/posts">{t("nav.blog")}</Link>
            <Link href="/contact">{t("contactPage.navLabel")}</Link>
            <Link href="/terms">{t("legal.terms")}</Link>
            <Link href="/privacy">{t("legal.privacy")}</Link>
          </nav>
        </div>
        <div className="relative border-t border-white/10 py-2 text-xs">
          <p className="absolute top-2 left-0 flex min-h-11 items-center">{t("legal.rights")}</p>
          <details>
            <summary className="ml-auto min-h-11 w-fit cursor-pointer py-3.5 hover:text-white">{partnerLabel}</summary>
          <nav
            aria-label="Partner directories"
            className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs text-zinc-500"
          >
            {DIRECTORY_LINKS.map(({ label, href }) => (
              <a
                key={href}
                href={href}
                target="_blank"
                rel="noopener"
                className="hover:text-white"
              >
                {label}
              </a>
            ))}
          </nav>
          <nav
            aria-label="Directory listing badges"
            className="mt-2 flex flex-wrap items-center gap-4"
          >
            <a
              href="https://tulimoa.com/discover/scro"
              target="_blank"
              rel="noopener"
              data-tulimoa-badge="light"
            >
              <img
                src="https://tulimoa.com/badge/light.svg"
                alt="Listed on Tulimoa"
                width={150}
                height={41}
                style={{ maxWidth: "100%", height: "auto" }}
              />
            </a>
            <a
              href="https://turbo0.com/item/scro"
              target="_blank"
              rel="noopener"
            >
              <img
                src="https://img.turbo0.com/badge-listed-light.svg"
                alt="Listed on Turbo0"
                style={{ height: 54, width: "auto" }}
              />
            </a>
            <a href="https://tooldisk.com" target="_blank" rel="noopener">
              <img
                src="https://tooldisk.com/badge/badge_light.svg"
                alt="Featured on ToolDisk.com"
                width={200}
                height={54}
              />
            </a>
          </nav>
          </details>
        </div>
      </div>
    </footer>
  );
}
