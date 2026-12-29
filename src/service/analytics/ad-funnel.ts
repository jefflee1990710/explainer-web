import type { UxEvent } from '@/model/ux-event';

// Count paid clicks, not page loads or cookies (one click may open two webviews).
const change = Date.parse('2026-12-27T15:11:00Z');
const halfHour = 30 * 60_000;
export const funnelEvents = [
  'page_view', 'landing_visible', 'landing_active_3s', 'landing_active_10s', 'landing_active_30s',
  'landing_exit', 'scroll_depth', 'signup_form_visible', 'demo_video_play', 'demo_video_complete',
  'start_now_click', 'challenge_rules_click', 'signup_cta_click', 'auth_page_loaded', 'auth_form_engaged',
  'email_input_started', 'password_input_started', 'terms_checked', 'google_button_click',
  'signup_validation_failed', 'auth_submit_attempt', 'auth_google_cancelled', 'auth_failed',
  'auth_session_failed', 'legal_accept_error', 'sign_up', 'email_verified', 'trial_credit_granted',
  'landing_lcp', 'landing_js_error',
];

type Click = {
  campaign: string; device: string; browser: string; period: string; landing: string;
  events: Set<string>; last: number; uid?: string;
};

function deviceInfo(ua: string) {
  const device = /iPhone|iPad|iPod/i.test(ua) ? 'iOS' : /Android/i.test(ua) ? 'Android' : ua ? 'Desktop' : 'Unknown';
  const browser = /Twitter(?:Android| for|\/)|TwitterKit/i.test(ua) ? 'X' : /; wv\)|Instagram|FBAV|FBAN/i.test(ua) ? 'WebView'
    : /Edg/i.test(ua) ? 'Edge' : /Chrome|CriOS/i.test(ua) ? 'Chrome' : /Firefox|FxiOS/i.test(ua) ? 'Firefox'
    : /Safari/i.test(ua) ? 'Safari' : 'Other';
  return { device, browser };
}

// Input is chronological. Never send click IDs, URLs or user identifiers to the dashboard.
export async function buildAdFunnel(rows: AsyncIterable<UxEvent> | Iterable<UxEvent>, now: number) {
  const clicks = new Map<string, Click>();
  const sessions = new Map<string, Click>();
  const outcomes = new Map<string, Set<string>>();
  const registered = new Set<string>();
  for await (const row of rows) {
    const { event, clerkUserId: uid, params, sessionId } = row;
    if (event === 'email_verified' || event === 'trial_credit_granted') {
      if (row.source === 'server' && uid) {
        const events = outcomes.get(uid) ?? new Set<string>();
        events.add(event);
        outcomes.set(uid, events);
      }
      continue;
    }
    const at = row.createdAt.getTime();
    const [path, query] = (row.path || '').split('?');
    const search = new URLSearchParams(query);
    const id = search.get('twclid');
    const campaign = /^scro_dollar_(a|b|c|d4)$/.exec(search.get('utm_campaign') || '')?.[1];
    if (sessionId && (id || search.has('utm_source'))) sessions.delete(sessionId);
    let click = id ? clicks.get(id) : sessionId ? sessions.get(sessionId) : undefined;
    if (id && !click && campaign && (path === '/free-trial' || path === '/challenge')) {
      click = { campaign: campaign.toUpperCase(), ...deviceInfo(row.userAgent || ''),
        period: at < change ? '改版前' : '改版後', landing: path, last: at, events: new Set() };
      clicks.set(id, click);
    }
    if (!click || (!id && (at - click.last > halfHour || search.has('utm_source')))) continue;
    if (sessionId) sessions.set(sessionId, click);
    if (id && event === 'page_view' && click.events.has(event) && path === click.landing) click.events.add('repeat_click_id');
    if (event === 'sign_up') {
      if (!uid || row.source !== 'server' || params?.accountKind === 'signed_in' || registered.has(uid)) continue;
      registered.add(uid);
      click.uid = uid;
    }
    if (params?.mode === 'sign-in' && event !== 'sign_up') continue;
    click.last = at;
    click.events.add(event);
    if (event === 'scroll_depth' && [25, 50, 75, 100].includes(Number(params?.percent))) click.events.add(`scroll_${Number(params?.percent)}`);
    if (event === 'landing_lcp' && Number(params?.ms) > 2500) click.events.add('slow_lcp');
  }
  return Array.from(clicks.values(), ({ last, events, uid, ...group }) => {
    if (uid) for (const outcome of outcomes.get(uid) ?? []) events.add(outcome);
    const started = ['email_input_started', 'password_input_started', 'google_button_click', 'auth_submit_attempt'].some(key => events.has(key));
    if (started) events.add('started');
    if (started && !uid && now - last >= halfHour) events.add('signup_abandoned');
    return { ...group, events: [...events] };
  });
}

export type AdClick = Awaited<ReturnType<typeof buildAdFunnel>>[number];
