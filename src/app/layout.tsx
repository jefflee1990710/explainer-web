import type { Metadata } from "next";
import { Geist_Mono, Noto_Sans_TC } from "next/font/google";
import { GoogleAnalytics } from "@/presentation/components/analytics/google-analytics";
import { XPixel } from "@/presentation/components/analytics/x-pixel";
import { AdhocBonusProvider } from "@/presentation/components/adhoc-bonus";
import { I18nProvider } from "@/presentation/components/i18n-provider";
import { adhocBonusPercent } from "@/service/billing/promo";
import { getSiteUrl } from "@/util/app-url";
import { getMessages } from "@/util/i18n";
import { getRequestLocale } from "@/util/i18n/request-locale";
import { openGraphLocale, socialImage } from "@/util/seo/public-metadata";
import "./globals.css";

const notoSansTc = Noto_Sans_TC({
  variable: "--font-body",
  // Variable weights return extension-based font URLs supported by next/font.
  weight: "variable",
  display: "swap",
  // CJK is not a preloadable subset; webpack errors without this, and Turbopack 16.3
  // then fails resolving the many unicode-range files.
  preload: false,
});

const geistMono = Geist_Mono({
  variable: "--font-mono",
  subsets: ["latin"],
});

export async function generateMetadata(): Promise<Metadata> {
  const locale = await getRequestLocale();
  const messages = getMessages(locale);
  const siteUrl = getSiteUrl();
  return {
    metadataBase: new URL(siteUrl),
    applicationName: "Scro",
    robots: {
      index: true,
      follow: true,
      googleBot: {
        index: true,
        follow: true,
        "max-image-preview": "large",
        "max-snippet": -1,
        "max-video-preview": -1,
      },
    },
    title: {
      default: messages.meta.title,
      template: "%s",
    },
    description: messages.meta.description,
    keywords: [
      "Scro",
      "AI Influencer",
      "Virtual KOL",
      "Explainer Video",
      "Paper Cutout Explainer",
      "Whiteboard Explainer",
      "Talking Head Video",
      "120s AI Lip Sync",
      "Cantonese AI Video",
      "Product Promo Video",
      "UGC Video Generator",
      "Scro Swap",
      "AI Video Character Swap",
      "AI Video Teleport",
      "SAM 3 Poster Studio",
      "Scro AI Video Editor",
      "Custom Wardrobe AI",
    ],
    authors: [{ name: "Scro", url: siteUrl }],
    creator: "Scro",
    publisher: "Scro",
    openGraph: {
      title: messages.meta.title,
      description: messages.meta.description,
      url: siteUrl,
      siteName: "Scro",
      type: "website",
      locale: openGraphLocale(locale),
      images: socialImage(messages.meta.title),
    },
    twitter: {
      card: "summary_large_image",
      title: messages.meta.title,
      description: messages.meta.description,
      images: ["/opengraph-image"],
    },
  };
}

export default async function RootLayout({ children }: LayoutProps<"/">) {
  const initialLocale = await getRequestLocale();

  return (
    <html
      lang={initialLocale}
      className={`${notoSansTc.variable} ${geistMono.variable} h-full antialiased`}
      suppressHydrationWarning
    >
      <body
        className="flex min-h-dvh flex-col bg-background font-sans text-foreground"
      >
        <GoogleAnalytics />
        <XPixel />
        <I18nProvider initialLocale={initialLocale}>
          <AdhocBonusProvider percent={adhocBonusPercent()}>{children}</AdhocBonusProvider>
        </I18nProvider>
      </body>
    </html>
  );
}
