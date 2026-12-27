import type { TrialClaimCode } from '@/presentation/actions/free-trial';

// Expected restrictions are public; unexpected exceptions never expose their details.
const messages: Record<TrialClaimCode, { zh: string; en: string }> = {
  unavailable: { zh: '免費額度尚未開放或暫時無法領取，請稍後再試。', en: 'Free credits are not available yet or are temporarily unavailable. Please try again later.' },
  'invalid-device': { zh: '無法確認此瀏覽器，請允許本機儲存並重新載入頁面。', en: 'We could not verify this browser. Allow local storage and reload the page.' },
  'sign-in-required': { zh: '請先登入帳戶，再領取免費額度。', en: 'Please sign in before claiming free credits.' },
  'email-not-verified': { zh: '請先驗證電郵，再重新領取。', en: 'Please verify your email before trying again.' },
  'disposable-email': { zh: '臨時電郵不符合領取資格，請使用一般電郵並完成驗證。', en: 'A temporary email is not eligible. Use a regular email address and verify it.' },
  'missing-ip': { zh: '無法確認網絡連線，請檢查連線後再試。', en: 'We could not verify your network connection. Check your connection and try again.' },
  turnstile: { zh: '安全驗證失敗或已過期，請重新完成驗證後再試。', en: 'Verification failed or expired. Complete the security check again and retry.' },
  'daily-limit': { zh: '今日 20 名／US$20 免費額度已領完，請於香港時間午夜重設後再試。', en: 'Today’s 20 claims / US$20 limit has been reached. Please try again after midnight Hong Kong time.' },
  'already-claimed': { zh: '此帳戶或電郵已領取，或此裝置／網絡於過去 24 小時內已領取。每個帳戶及電郵限領一次，裝置／網絡限制為 24 小時。', en: 'Free credits have already been claimed by this account or email, or by this device/network in the past 24 hours. Each account and email can claim once; the device/network restriction lasts 24 hours.' },
  blocked: { zh: '此帳戶已停用，無法領取免費額度。如有疑問，請聯絡支援。', en: 'This account is blocked and cannot claim free credits. Contact support if you need help.' },
  'account-unavailable': { zh: '目前無法確認帳戶資料，請重新登入後再試。', en: 'Your account could not be confirmed. Please sign in again and retry.' },
};

export function trialClaimMessage(code: string | undefined, isZh: boolean): string {
  const copy = code && Object.hasOwn(messages, code) ? messages[code as TrialClaimCode] : undefined;
  return copy ? (isZh ? copy.zh : copy.en) : (isZh ? '目前無法領取，請稍後再試。' : 'Unable to claim right now. Please try again later.');
}
