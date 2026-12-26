import type { Metadata } from "next";
import { PolicyLayout } from "@/presentation/components/legal/policy-layout";
import { getAuthSession } from "@/service/auth";
import { LandingCanvasShowcase } from "@/presentation/components/landing-canvas-showcase";
import { Suspense } from "react";
import Link from "next/link";
import { LandingHero } from "@/presentation/components/landing-hero";
import { canvasLaunchHref } from "@/presentation/components/canvas-launch-href";
import { PLANS } from "@/service/billing/plans";
import { commerceLocale } from "@/service/canvas/commerce/catalog";
import { HomeCollaboration } from "./home-collaboration";
import { HomePlaza } from "./home-plaza";
import { HomeTutorials } from "./home-tutorials";
import { homeCopy } from "./home-copy";
import { getSiteUrl } from "@/util/app-url";
import { getMessages } from "@/util/i18n";
import { getRequestLocale } from "@/util/i18n/request-locale";
import { publicPageMetadata } from "@/util/seo/public-metadata";

export async function generateMetadata(): Promise<Metadata> {
  const locale = await getRequestLocale();
  const messages = getMessages(locale);
  return publicPageMetadata({
    title: messages.meta.title,
    description: messages.meta.description,
    path: "/",
    locale,
  });
}

// Stream the two public feeds independently so neither blocks the hero or walkthrough.
export default async function HomePage() {
  const [session, locale] = await Promise.all([getAuthSession(), getRequestLocale()]);
  const messages = getMessages(locale);
  const siteUrl = getSiteUrl();
  const lang = commerceLocale(locale);
  const copy = homeCopy[lang];
  const signedIn = Boolean(session);

  const jsonLd = {
    "@context": "https://schema.org",
    "@graph": [
      {
        "@type": "Organization",
        "@id": `${siteUrl}/#organization`,
        name: "Scro",
        slogan: messages.landing.hero.title,
        url: siteUrl,
        logo: `${siteUrl}/icon.svg`,
        contactPoint: [
          {
            "@type": "ContactPoint",
            email: "cs@thenovax.com",
            contactType: "customer support",
          },
        ],
      },
      {
        "@type": "WebSite",
        "@id": `${siteUrl}/#website`,
        url: siteUrl,
        name: "Scro",
        description: messages.meta.description,
        publisher: {
          "@id": `${siteUrl}/#organization`,
        },
      },
      {
        "@type": "SoftwareApplication",
        "@id": `${siteUrl}/#software`,
        name: "Scro Canvas",
        applicationCategory: "MultimediaApplication",
        operatingSystem: "Web",
        url: siteUrl,
        description: messages.meta.description,
        offers: {
          "@type": "AggregateOffer",
          lowPrice: String(PLANS.starter.amountUsd),
          highPrice: String(PLANS.scale.amountUsd),
          priceCurrency: "USD",
          offerCount: Object.keys(PLANS).length,
          url: `${siteUrl}/pricing`,
        },
        featureList: [
          "Connect reusable text, voice, image and video nodes in Canvas",
          "Build workflows from natural language with Canvas Assistant",
          "Collaborate on scripts with shared cursors and live text editing",
          "Create voiceovers and lip-synced talking heads",
          "Storyboard short films and animate cartoon characters",
          "Copy Canvas Plaza workflows for fashion and product photography",
        ],
      },
    ],
  };

  return (
    <PolicyLayout>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd) }}
      />
      <LandingHero signedIn={signedIn} />
      <LandingCanvasShowcase signedIn={signedIn} />
      <div className="bg-[#0d0e13] px-4 text-white md:px-8">
        <HomeCollaboration lang={lang} signedIn={signedIn} />
        <Suspense fallback={<div aria-hidden className="min-h-[48rem]" />}>
          <HomePlaza lang={lang} />
        </Suspense>
        <Suspense fallback={<div aria-hidden className="min-h-[32rem]" />}>
          <HomeTutorials lang={lang} />
        </Suspense>
      </div>
      <section className="bg-[#c6f24b] px-4 py-14 text-[#12141c] md:px-8">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-6">
          <h2 className="font-display text-3xl font-bold tracking-tight sm:text-5xl">{copy.end}</h2>
          <div className="flex flex-wrap gap-3"><Link href={canvasLaunchHref(signedIn)} className="inline-flex min-h-12 items-center rounded-full bg-[#12141c] px-7 font-bold text-white hover:text-[#c6f24b]">{copy.open}</Link><Link href="/free-trial" className="inline-flex min-h-12 items-center rounded-full border border-[#12141c]/30 px-7 font-bold text-[#12141c] hover:bg-white">Free trial / 免費試用</Link></div>
        </div>
      </section>
    </PolicyLayout>
  );
}
