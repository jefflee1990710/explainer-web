'use client';

import { useEffect, useRef } from 'react';
import { landingMetrics } from './landing-metrics';
import { track } from './track';

type LandingPage = '/free-trial' | '/challenge';

export function LandingTracker({ page }: { page: LandingPage }) {
  const marker = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    const root = marker.current?.closest('main');
    if (!root) return;
    let disposed = false;
    let timer: number | undefined;
    const controller = new AbortController();
    const { signal } = controller;
    const metrics = landingMetrics((event, params) => track(event, { landingPath: page, ...params }));
    const visible = () => !disposed && document.visibilityState === 'visible' && location.pathname === page;
    const scroll = () => {
      if (visible()) metrics.scroll(window.scrollY, document.documentElement.scrollHeight - window.innerHeight);
    };

    // Observe signup methods, not the claim panel, which can also contain sign-in or credit controls.
    const claim = root.querySelector('#claim');
    const signup = () => claim?.querySelector('[data-signup-form]');
    const fields = typeof IntersectionObserver === 'undefined' ? null : new IntersectionObserver(entries => {
      if (!visible()) return;
      const form = signup();
      if (entries.some(entry => form?.contains(entry.target) && entry.isIntersecting && entry.intersectionRatio >= 0.5)) {
        metrics.once('signup_form_visible');
      }
    }, { threshold: 0.5 });
    function observeFields() {
      fields?.disconnect();
      if (visible()) signup()?.querySelectorAll(':scope > button[type="button"],input[type="email"],input[type="password"]').forEach(field => fields?.observe(field));
    }
    const changes = new MutationObserver(observeFields);
    if (claim) changes.observe(claim, { subtree: true, childList: true, attributeFilter: ['data-signup-form'] });

    // Only report document LCP for direct landings, not a preceding SPA route.
    const navigation = performance.getEntriesByType('navigation')[0];
    let lcp: PerformanceObserver | undefined;
    let paint = 0;
    function reportPaint() {
      if (paint && location.pathname === page) metrics.once('landing_lcp', { ms: Math.round(paint) });
    }
    if (navigation && new URL(navigation.name).pathname === page &&
        window.PerformanceObserver?.supportedEntryTypes?.includes('largest-contentful-paint')) {
      lcp = new PerformanceObserver(list => { paint = list.getEntries().at(-1)?.startTime ?? paint; });
      lcp.observe({ type: 'largest-contentful-paint', buffered: true });
      window.addEventListener('pointerdown', reportPaint, { signal, capture: true });
      window.addEventListener('keydown', reportPaint, { signal, capture: true });
    }
    window.addEventListener('error', event => {
      if (visible()) metrics.once('landing_js_error', { typeError: Number(event.error instanceof TypeError) });
    }, { signal });

    function tick() {
      window.clearTimeout(timer);
      const delay = metrics.update(performance.now(), visible());
      if (delay !== undefined) timer = window.setTimeout(tick, delay);
    }
    function sync() {
      if (!visible()) reportPaint();
      if (visible()) metrics.once('landing_visible', { version: 2, viewportWidth: window.innerWidth, viewportHeight: window.innerHeight });
      tick();
      scroll();
      observeFields();
    }
    function exit() {
      window.clearTimeout(timer);
      metrics.exit(performance.now());
    }
    function onPageHide(event: PageTransitionEvent) {
      // A cached document can resume the same visit on pageshow.
      if (!event.persisted) return exit();
      window.clearTimeout(timer);
      metrics.update(performance.now(), false);
    }
    root.addEventListener('click', event => {
      if (!visible() || !(event.target instanceof Element)) return;
      const cta = event.target.closest('[data-landing-cta]')?.getAttribute('data-landing-cta');
      if (cta === 'start') metrics.once('start_now_click');
      if (cta === 'rules') metrics.once('challenge_rules_click');
      if (cta === 'signup') metrics.once('signup_cta_click');
    }, { capture: true, signal });
    const demo = root.querySelector('video[data-landing-demo]');
    demo?.addEventListener('play', () => { if (visible()) metrics.once('demo_video_play'); }, { signal });
    demo?.addEventListener('ended', () => { if (visible()) metrics.once('demo_video_complete'); }, { signal });
    window.addEventListener('scroll', scroll, { passive: true, signal });
    window.addEventListener('resize', scroll, { signal });
    window.addEventListener('pagehide', onPageHide, { signal });
    window.addEventListener('pageshow', sync, { signal });
    document.addEventListener('visibilitychange', sync, { signal });
    // Skip React Strict Mode's throwaway effect without delaying real user interactions.
    queueMicrotask(() => { if (!disposed) sync(); });
    return () => {
      disposed = true;
      controller.abort();
      lcp?.disconnect();
      changes.disconnect();
      fields?.disconnect();
      exit();
    };
  }, [page]);
  return <span ref={marker} hidden />;
}
