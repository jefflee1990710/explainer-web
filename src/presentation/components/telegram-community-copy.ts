export const TELEGRAM_COMMUNITY_URL = 'https://t.me/scro_aicg';
export function telegramCopy(locale: string) {
  if (locale === 'zh-Hant') return { title: '加入 Scro AI 創作社群', body: '免費教學、實用 Prompt、創作資源與可編輯 Canvas 工作流。', join: '加入 Telegram', later: '稍後再說', close: '關閉社群邀請', banner: '免費 AI 教學、Prompt 與資源，每次創作都有新靈感。' };
  if (locale === 'zh-Hans') return { title: '加入 Scro AI 创作社区', body: '免费教程、实用 Prompt、创作资源与可编辑 Canvas 工作流。', join: '加入 Telegram', later: '稍后再说', close: '关闭社区邀请', banner: '免费 AI 教程、Prompt 与资源，每次创作都有新灵感。' };
  return { title: 'Create more with the Scro AI community', body: 'Free tutorials, ready-to-use prompts, creative resources and editable Canvas workflows.', join: 'Join Telegram', later: 'Maybe later', close: 'Close community invitation', banner: 'Free AI tutorials, prompts & resources. Your next idea starts here.' };
}
