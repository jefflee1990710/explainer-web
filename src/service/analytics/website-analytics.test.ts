import assert from "node:assert/strict";
import { test } from "node:test";
import {
  bucketLandingPath,
  buildWebsiteAnalyticsFromEvents,
  classifyReferrer,
  classifyVisitorDevice,
  extractAuthNextParam,
  normalizeWebsitePath,
  type WebsiteAnalyticsEventInput,
} from "@/service/analytics/website-analytics";

test("normalizeWebsitePath and bucketLandingPath group blog post URLs and strip query strings", () => {
  assert.equal(normalizeWebsitePath("/pricing?hl=zh-Hant"), "/pricing");
  assert.equal(normalizeWebsitePath("/posts/"), "/posts");
  assert.equal(bucketLandingPath("/posts/ai-influencer-guide"), "/posts/[slug]");
  assert.equal(bucketLandingPath("/posts"), "/posts");
  assert.equal(extractAuthNextParam("/sign-in?next=%2Facademy%2Fkeep-what-works"), "/academy/keep-what-works");
  assert.equal(classifyVisitorDevice("AdsBot-Google (+http://www.google.com/adsbot.html)"), "Bot / Crawler");
  assert.equal(classifyVisitorDevice("Mozilla/5.0 (iPhone; CPU iPhone OS 18_0) Instagram 350.0"), "In-App WebView");
});

test("classifyReferrer categorizes search, AI referrals, social, and direct traffic", () => {
  assert.equal(classifyReferrer(null).channel, "直接流量 (Direct)");
  assert.equal(classifyReferrer("https://www.scro.io/pricing").host, "(direct)");
  assert.equal(
    classifyReferrer("https://www.google.com/search?q=scro").channel,
    "自然搜尋 (Organic Search)",
  );
  assert.equal(
    classifyReferrer("https://chatgpt.com/").channel,
    "AI 搜尋推薦 (AI / LLM Referral)",
  );
  assert.equal(
    classifyReferrer("https://www.instagram.com/").channel,
    "社群媒體 (Social)",
  );
});

test("buildWebsiteAnalyticsFromEvents links anonId to sign-up and studio flow across the 4-stage funnel", () => {
  const base = new Date("2026-10-30T01:00:00.000Z").getTime();
  const events: WebsiteAnalyticsEventInput[] = [
    // Visitor 1: enters /, visits /pricing, goes to /sign-up, completes sign_up, enters /app
    {
      event: "page_view",
      anonId: "anon_1",
      sessionId: "sess_1",
      path: "/",
      referrer: "https://www.google.com/",
      locale: "zh-Hant",
      createdAt: new Date(base + 1000),
    },
    {
      event: "page_view",
      anonId: "anon_1",
      sessionId: "sess_1",
      path: "/pricing",
      locale: "zh-Hant",
      createdAt: new Date(base + 2000),
    },
    {
      event: "page_view",
      anonId: "anon_1",
      sessionId: "sess_1",
      path: "/sign-up",
      locale: "zh-Hant",
      createdAt: new Date(base + 3000),
    },
    {
      event: "sign_up",
      anonId: "anon_1",
      sessionId: "sess_1",
      clerkUserId: "user_1",
      userEmail: "founder@hk.co",
      path: "/sign-up",
      params: { method: "google" },
      createdAt: new Date(base + 4000),
    },
    {
      event: "page_view",
      anonId: "anon_1",
      sessionId: "sess_1",
      clerkUserId: "user_1",
      path: "/app/canvas",
      createdAt: new Date(base + 5000),
    },
    // Visitor 2: enters /cantonese, goes to /sign-in, fails auth and drops off
    {
      event: "page_view",
      anonId: "anon_2",
      sessionId: "sess_2",
      path: "/cantonese",
      referrer: "https://chatgpt.com/",
      locale: "zh-Hant",
      createdAt: new Date(base + 6000),
    },
    {
      event: "page_view",
      anonId: "anon_2",
      sessionId: "sess_2",
      path: "/sign-in",
      locale: "zh-Hant",
      createdAt: new Date(base + 7000),
    },
    {
      event: "auth_failed",
      anonId: "anon_2",
      sessionId: "sess_2",
      path: "/sign-in",
      params: { mode: "sign-in", method: "email", code: "auth/invalid-credential" },
      createdAt: new Date(base + 8000),
    },
    // Visitor 3: single-page bounce on /posts/intro
    {
      event: "page_view",
      anonId: "anon_3",
      sessionId: "sess_3",
      path: "/posts/intro-guide",
      locale: "en",
      createdAt: new Date(base + 9000),
    },
  ];

  const report = buildWebsiteAnalyticsFromEvents(events, {
    newSignUps7d: 5,
    newSignUps30d: 18,
  });

  assert.equal(report.kpis.uniqueWebsiteVisitors, 3);
  assert.equal(report.kpis.totalPublicPageViews, 4);
  assert.equal(report.kpis.visitorsReachedAuth, 2);
  assert.equal(report.kpis.convertedToAccountVisitors, 1);
  assert.equal(report.kpis.visitorsEnteredStudio, 1);

  assert.equal(report.funnel.length, 4);
  assert.equal(report.funnel[0]?.visitorCount, 3);
  assert.equal(report.funnel[1]?.visitorCount, 2);
  assert.equal(report.funnel[2]?.visitorCount, 1);
  assert.equal(report.funnel[3]?.visitorCount, 1);

  assert.equal(report.authBreakdown.signUpSuccessUsers, 1);
  assert.equal(report.authBreakdown.googleAuthCount, 1);
  assert.equal(report.authBreakdown.authFailureCount, 1);

  assert.equal(report.step2DropOffReasons.length, 1);
  assert.equal(report.step2DropOffReasons[0]?.reasonId, "auth_error_blocked");

  const blogLanding = report.landingPages.find((p) => p.path === "/posts/[slug]");
  assert.ok(blogLanding);
  assert.equal(blogLanding.entrySessions, 1);
  assert.equal(blogLanding.bounceSessions, 1);
  assert.equal(blogLanding.bounceRatePercent, 100);

  const visitor1 = report.recentVisitors.find((v) => v.anonId === "anon_1");
  assert.ok(visitor1);
  assert.equal(visitor1.authOutcome, "signed_up");
  assert.equal(visitor1.reachedStudio, true);
  assert.equal(visitor1.userEmail, "founder@hk.co");
});

test("Canvas entry requires a normalized Canvas page view, never legal or generic app events", () => {
  const paths = ["/app", "/app/videos/new", "/legal/accept", "/app/canvas/other", "/app/canvas/[id]", "/app/canvas?project=private", "/app/canvas/?hl=en", "/app/canvas#node"];
  const events: WebsiteAnalyticsEventInput[] = paths.map((path, index) => ({
    event: "page_view", path, anonId: `visitor_${index}`, createdAt: new Date(),
  }));
  events.push({ event: "legal_accepted", path: "/legal/accept", anonId: "legal", createdAt: new Date() });
  events.push({ event: "canvas_action", category: "editor", path: "/app/canvas", anonId: "action_only", createdAt: new Date() });
  const report = buildWebsiteAnalyticsFromEvents(events);
  assert.equal(report.kpis.visitorsEnteredStudio, 4);
  assert.equal(report.observation.eventCount, events.length);
  assert.ok(!report.recentVisitors.find((v) => v.anonId === "legal")?.reachedStudio);
  assert.ok(!report.recentVisitors.find((v) => v.anonId === "action_only")?.reachedStudio);
});

test("buildWebsiteAnalyticsFromEvents diagnoses Step 2 and Step 3 drop-off reasons accurately", () => {
  const base = new Date("2026-10-30T02:00:00.000Z").getTime();
  const events: WebsiteAnalyticsEventInput[] = [
    // Step 2 drop-off A: cancelled Google popup
    {
      event: "page_view",
      anonId: "anon_google_cancel",
      path: "/sign-up",
      createdAt: new Date(base + 1000),
    },
    {
      event: "auth_google_cancelled",
      anonId: "anon_google_cancel",
      path: "/sign-up",
      params: { mode: "sign-up", method: "google", code: "auth/popup-closed-by-user" },
      createdAt: new Date(base + 2000),
    },
    // Step 2 drop-off B: Academy lock redirect
    {
      event: "page_view",
      anonId: "anon_academy_lock",
      path: "/sign-in?next=%2Facademy%2Fhot-take-reels",
      createdAt: new Date(base + 3000),
    },
    // Step 3 drop-off C: signed up, saw legal dialog on /app, did not accept
    {
      event: "sign_up",
      anonId: "anon_legal_stop",
      clerkUserId: "user_legal",
      path: "/sign-up",
      params: { method: "google" },
      createdAt: new Date(base + 4000),
    },
    {
      event: "legal_dialog_shown",
      anonId: "anon_legal_stop",
      clerkUserId: "user_legal",
      path: "/app/canvas",
      params: { firstTime: true },
      createdAt: new Date(base + 5000),
    },
  ];

  const report = buildWebsiteAnalyticsFromEvents(events);
  assert.equal(report.authBreakdown.googleCancelledCount, 1);

  const step2Ids = report.step2DropOffReasons.map((r) => r.reasonId);
  assert.ok(step2Ids.includes("google_popup_cancelled"));
  assert.ok(step2Ids.includes("academy_lock_redirect"));

  const step3Ids = report.step3DropOffReasons.map((r) => r.reasonId);
  assert.ok(step3Ids.includes("blocked_at_legal_dialog"));
});

test("buildWebsiteAnalyticsFromEvents blocks all bot and crawler traffic from KPIs, funnel, landing pages, and visitor rows", () => {
  const base = new Date("2026-10-30T03:00:00.000Z").getTime();
  const events: WebsiteAnalyticsEventInput[] = [
    // Real visitor
    {
      event: "page_view",
      anonId: "real_1",
      sessionId: "sess_real_1",
      path: "/",
      userAgent:
        "Mozilla/5.0 (iPhone; CPU iPhone OS 18_7 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.2 Mobile/15E148 Safari/604.1",
      createdAt: new Date(base + 1000),
    },
    // Googlebot
    {
      event: "page_view",
      anonId: "bot_google",
      sessionId: "sess_bot_1",
      path: "/pricing",
      userAgent:
        "Mozilla/5.0 (Linux; Android 6.0.1; Nexus 5X Build/MMB29P) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/153.0.8010.52 Mobile Safari/537.36 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)",
      createdAt: new Date(base + 2000),
    },
    // GoogleOther
    {
      event: "page_view",
      anonId: "bot_google_other",
      sessionId: "sess_bot_2",
      path: "/sign-up",
      userAgent:
        "Mozilla/5.0 (Linux; Android 6.0.1; Nexus 5X Build/MMB29P) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/153.0.8010.52 Mobile Safari/537.36 (compatible; GoogleOther)",
      createdAt: new Date(base + 3000),
    },
    // HeadlessChrome
    {
      event: "page_view",
      anonId: "bot_headless",
      sessionId: "sess_bot_3",
      path: "/cantonese",
      userAgent:
        "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) HeadlessChrome/153.0.8010.0 Safari/537.36",
      createdAt: new Date(base + 4000),
    },
    // OAI-SearchBot / Google-AdWords-Express / meta-webindexer
    {
      event: "page_view",
      anonId: "bot_oai",
      sessionId: "sess_bot_4",
      path: "/",
      userAgent:
        "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36; compatible; OAI-SearchBot/1.4; +https://openai.com/searchbot",
      createdAt: new Date(base + 5000),
    },
    {
      event: "page_view",
      anonId: "bot_adwords",
      sessionId: "sess_bot_5",
      path: "/sign-in",
      userAgent:
        "Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko; Mozilla/5.0, Google-AdWords-Express) Chrome/153.0.8010.52 Safari/537.36",
      createdAt: new Date(base + 6000),
    },
  ];

  const report = buildWebsiteAnalyticsFromEvents(events);
  assert.equal(report.kpis.uniqueWebsiteVisitors, 1);
  assert.equal(report.kpis.totalPublicPageViews, 1);
  assert.equal(report.kpis.totalSessions, 1);
  assert.equal(report.kpis.visitorsReachedAuth, 0);
  assert.equal(report.recentVisitors.length, 1);
  assert.equal(report.recentVisitors[0]?.anonId, "real_1");
  assert.equal(report.landingPages.length, 1);
  assert.equal(report.landingPages[0]?.path, "/");
});
