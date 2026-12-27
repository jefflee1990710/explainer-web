import { loadEnvConfig } from '@next/env';

// Require explicit opt-in for this run, even when Telegram credentials are configured.
async function send(method: string, payload: Record<string, string>) {
  if (!process.argv.includes('--send-to-telegram')) return;
  loadEnvConfig(process.cwd());
  const token = process.env.TELEGRAM_BOT_TOKEN || process.env.MARKETING_TELEGRAM_BOT_TOKEN;
  const chatId = process.env.TELEGRAM_CHAT_ID || process.env.MARKETING_TELEGRAM_CHAT_ID;
  if (!token || !chatId) throw new Error('Marketing Telegram credentials are missing');
  const response = await fetch(`https://api.telegram.org/bot${token}/${method}`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ chat_id: chatId, ...payload }), signal: AbortSignal.timeout(30000),
  });
  const result = await response.json();
  if (!response.ok || !result.ok) throw new Error(`Telegram delivery failed (${response.status})`);
}
export function sendMarketingPhotoToTelegram(photo: string, caption: string) {
  return send('sendPhoto', { photo, caption });
}
export function sendMarketingVideoToTelegram(video: string, caption: string) {
  return send('sendVideo', { video, caption });
}
export function sendMarketingTextToTelegram(text: string) {
  return send('sendMessage', { text });
}
