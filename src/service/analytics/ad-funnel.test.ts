import assert from 'node:assert/strict';
import test from 'node:test';
import type { UxEvent } from '@/model/ux-event';
import { buildAdFunnel } from './ad-funnel';

const path = '/free-trial?twclid=private&utm_campaign=scro_dollar_d4';
function event(name: string, extra: Partial<UxEvent> = {}): UxEvent {
  return { event: name, source: 'client', category: 'auth', sessionId: 'session', createdAt: new Date(0), ...extra };
}

test('one click across webviews, follows untagged session and joins earlier server receipts only', async () => {
  const server = { source: 'server', clerkUserId: 'secret' } as const;
  const rows = await buildAdFunnel([
    event('landing_visible', { path, sessionId: 'other' }), event('page_view', { path }),
    event('auth_page_loaded', { params: { mode: 'sign-in' } }), event('google_button_click'),
    event('email_verified', server), event('trial_credit_granted'), event('sign_up', server), event('sign_up'),
  ], 3600000);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].campaign, 'D4');
  assert.deepEqual(rows[0].events, ['landing_visible', 'page_view', 'google_button_click', 'sign_up', 'email_verified', 'started']);
  assert.doesNotMatch(JSON.stringify(rows), /private|secret/);
});

test('requires a paid click and 30 minutes of inactivity before inferring abandonment', async () => {
  const events = [event('page_view', { path: '/free-trial?utm_campaign=scro_dollar_a' }), event('email_input_started')];
  assert.equal((await buildAdFunnel(events, 3600000)).length, 0);
  events[0].path = path;
  assert.equal((await buildAdFunnel(events, 30000))[0].events.includes('signup_abandoned'), false);
  assert.equal((await buildAdFunnel(events, 1800000))[0].events.includes('signup_abandoned'), true);
});

test('inline signup joins the server receipt and stops attribution at an unrelated click', async () => {
  const server = { source: 'server', clerkUserId: 'one', params: { accountKind: 'registered' } } as const;
  const [click] = await buildAdFunnel([
    ...['landing_visible', 'signup_form_visible', 'email_input_started', 'auth_submit_attempt'].map(name => event(name, { path })),
    event('sign_up', server), event('trial_credit_granted', server),
    event('page_view', { path: '/other?twclid=other' }), event('google_button_click'),
  ], 3600000);
  assert.deepEqual(click.events, ['landing_visible', 'signup_form_visible', 'email_input_started', 'auth_submit_attempt', 'sign_up', 'trial_credit_granted', 'started']);
});
