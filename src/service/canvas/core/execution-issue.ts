import { ORPHAN_BUSY_ERROR, UPSTREAM_FAILED_ERROR } from './orphan-busy';
import type { WaitInfo } from './execution-monitor';
import type { CanvasNodeStatus } from '@/model/canvas';

// Only these codes and copy may cross the display boundary, never provider text.
const issues = {
  SUBMISSION_UNKNOWN: [false, '提交結果尚未確認。請重新整理並查看工作狀態，暫勿重送。', 'Submission unconfirmed. Refresh and check job status before submitting again.'],
  UPSTREAM_FAILED: [false, '此節點未執行。請先修正失敗的上游節點。', 'Not run. Fix the failed upstream node first.'],
  NOT_STARTED: [true, '上次工作未啟動。請重新執行。', 'The job did not start. Run it again.'],
  QUOTE_CHANGED: [false, '執行確認已失效。請檢查工作紀錄並重新取得報價。', 'Confirmation expired or changed. Check job history and request a new quote.'],
  INVALID_INPUTS: [false, '請檢查必要輸入、連線與模型設定。', 'Check required inputs, connections and model settings.'],
  INVALID_MODEL: [false, '模型無法使用。請選擇其他模型。', 'Model unavailable. Select another model.'],
  INSUFFICIENT_CREDIT: [false, '餘額不足。請先加值。', 'Insufficient credits. Top up first.'],
  BUDGET_LIMIT: [false, '請檢查畫布的預算上限與用量。', 'Check the canvas spending limit and usage.'],
  CONTENT_POLICY: [false, '內容未通過審核。請修改提示詞或素材。', 'Content rejected. Revise the prompt or source media.'],
  FRAME_UNAVAILABLE: [false, '無法擷取影格。請選擇影片結束前較早的時間點。', 'No frame was captured. Choose an earlier time before the end of the video.'],
  RATE_LIMITED: [true, '請求過多。請稍後重試。', 'Too many requests. Try again later.'],
  TIMEOUT: [true, '工作逾時。請檢查工作紀錄後再重試。', 'Job timed out. Check job history before retrying.'],
  PROVIDER_UNAVAILABLE: [true, '服務暫時無法使用。請稍後重試。', 'Service temporarily unavailable. Try later.'],
  EXECUTION_FAILED: [false, '執行失敗。請檢查輸入與工作紀錄，若持續失敗請聯絡支援。', 'Execution failed. Check inputs and job history. Contact support if it persists.'],
} as const;
export type CanvasIssueCode = keyof typeof issues;
type IssueInput = {
  lastError?: string; modelId?: string; lastJobId?: string; lastCostUsd?: number;
  lastRefundJobId?: string; lastRefundedUsd?: number;
  dispatchPhase?: 'dispatching' | 'accepted' | 'uncertain';
};

export function canvasIssueCode({ lastError = '', modelId, dispatchPhase }: IssueInput): CanvasIssueCode {
  if (dispatchPhase === 'uncertain' || dispatchPhase === 'dispatching') return 'SUBMISSION_UNKNOWN';
  const text = lastError.slice(0, 8192).trim();
  if (Object.hasOwn(issues, text)) return text as CanvasIssueCode;
  if (text === UPSTREAM_FAILED_ERROR) return 'UPSTREAM_FAILED';
  if (text === ORPHAN_BUSY_ERROR) return 'NOT_STARTED';
  if (/confirmation|new quote|price or inputs changed/i.test(text)) return 'QUOTE_CHANGED';
  if (/model unavailable|invalid model/i.test(text)) return 'INVALID_MODEL';
  if (/無法確認任務提交|提交結果不明|submission (?:unknown|uncertain)|ambiguous dispatch/i.test(text)) return 'SUBMISSION_UNKNOWN';
  if (modelId === 'ffmpeg:frame-grab' && /ENOENT.*[/\\]output\.jpg/i.test(text)) return 'FRAME_UNAVAILABLE';
  if (/moderation|content[_ ]policy|safety filter|nsfw|內容審核|違反政策/i.test(text)) return 'CONTENT_POLICY';
  if (/預算|spending limit|budget/i.test(text)) return 'BUDGET_LIMIT';
  if (/餘額不足|點數不足|insufficient credits?/i.test(text)) return 'INSUFFICIENT_CREDIT';
  if (/\b429\b|rate[_ -]?limit|too many requests/i.test(text)) return 'RATE_LIMITED';
  if (/timeout|timed out|逾時|超時/i.test(text)) return 'TIMEOUT';
  if (/\b50[0234]\b|temporarily unavailable|try later|服務暫時/i.test(text)) return 'PROVIDER_UNAVAILABLE';
  if (/invalid (?:input|node)|missing required|not_found|invalid_node|缺少|必要輸入|不支援|循環/i.test(text)) return 'INVALID_INPUTS';
  return 'EXECUTION_FAILED';
}

export function canvasIssue(input: IssueInput, receiptUsd?: number) {
  // A receipt from a previous run must never settle the current job's display.
  receiptUsd ??= input.lastRefundJobId === input.lastJobId ? input.lastRefundedUsd : undefined;
  const code = canvasIssueCode(input);
  const skipped = code === 'UPSTREAM_FAILED' || code === 'NOT_STARTED';
  const trace = !skipped && /^[a-f0-9]{24}$/i.test(input.lastJobId ?? '') ? input.lastJobId : undefined;
  // refundedAt is a legacy claim marker, not evidence that the wallet was credited.
  const billing: 'not_charged' | 'refund_unconfirmed' | 'refunded' | 'unknown' =
    trace && receiptUsd !== undefined && receiptUsd > 0 && receiptUsd === input.lastCostUsd ? 'refunded'
    : (input.lastCostUsd === 0 || receiptUsd === 0) && trace ? 'not_charged'
    : input.lastCostUsd !== undefined && input.lastCostUsd > 0 && trace ? 'refund_unconfirmed' : 'unknown';
  return { code, retryable: issues[code][0], billing, ...(trace ? { trace } : {}) } as const;
}
export type CanvasIssue = ReturnType<typeof canvasIssue>;

export function describeCanvasIssue(issue: CanvasIssue, zh: boolean) {
  const billing = issue.billing === 'refunded' ? (zh ? '已退款' : 'Refunded')
    : issue.billing === 'not_charged' ? (zh ? '未扣款' : 'Not charged')
    : issue.billing === 'refund_unconfirmed' ? (zh ? '退款尚未確認，請查閱帳戶紀錄' : 'Refund unconfirmed. Check wallet history.')
    : (zh ? '扣款狀態未確認' : 'Billing unconfirmed');
  return [issues[issue.code][zh ? 1 : 2], billing, issue.code, issue.trace && `${zh ? '追蹤碼' : 'Trace'}: ${issue.trace}`].filter(Boolean).join(' · ');
}

// A reservation isn't execution. A previous preview never masks a new job or failure.
export function canvasDisplayStatus(status: CanvasNodeStatus = 'idle', wait?: WaitInfo, outdated = false, recovering = false): CanvasNodeStatus | 'attention' | 'waiting' | 'outdated' {
  if (wait) return wait.blockers.length ? 'attention' : 'waiting';
  if (recovering) return 'waiting';
  if (outdated && (status === 'completed' || status === 'idle')) return 'outdated';
  return status;
}
