import assert from 'node:assert/strict';
import test from 'node:test';
import { trialClaimMessage } from './trial-claim-message';

// Every expected restriction has actionable copy in both supported languages.
const cases = [
  ['unavailable', /尚未開放/, /not available/],
  ['invalid-device', /瀏覽器/, /browser/],
  ['sign-in-required', /登入/, /sign in/],
  ['email-not-verified', /驗證電郵/, /verify your email/],
  ['disposable-email', /臨時電郵/, /temporary email/],
  ['missing-ip', /網絡/, /network/],
  ['turnstile', /驗證失敗/, /Verification failed/],
  ['daily-limit', /香港時間午夜/, /midnight Hong Kong time/],
  ['already-claimed', /已領取/, /already been claimed/],
  ['blocked', /停用/, /blocked/],
  ['account-unavailable', /帳戶/, /account/],
] as const;

for (const [code, zh, en] of cases) {
  test(`${code} has localized restriction copy instead of the generic error`, () => {
    assert.match(trialClaimMessage(code, true), zh);
    assert.match(trialClaimMessage(code, false), en);
    assert.notEqual(trialClaimMessage(code, true), trialClaimMessage(undefined, true));
    assert.notEqual(trialClaimMessage(code, false), trialClaimMessage(undefined, false));
  });
}

test('unknown failures keep generic copy and never display raw errors', () => {
  for (const zh of [true, false]) {
    assert.equal(trialClaimMessage('internal-secret-error', zh), trialClaimMessage(undefined, zh));
    assert.doesNotMatch(trialClaimMessage('internal-secret-error', zh), /internal-secret/);
  }
});
