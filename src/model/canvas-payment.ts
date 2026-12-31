// Closed choices keep free-form project content out of analytics.
export const SURVEY_REASONS = [
  'free_only', 'price', 'quality', 'confusing', 'missing_feature', 'alternative', 'later', 'other', 'skip',
] as const;
export type SurveyReason = typeof SURVEY_REASONS[number];
export const PAYMENT_STEPS = [
  'canvas_topup_viewed', 'canvas_topup_dismissed', 'canvas_checkout_clicked', 'canvas_checkout_opened',
  'canvas_checkout_cancelled', 'canvas_checkout_closed', 'canvas_checkout_failed', 'canvas_popup_blocked',
  'canvas_payment_pending', 'canvas_credit_received',
] as const;
export const CANVAS_TOPUP_PACK_IDS = ['pack5', 'pack10', 'pack20', 'pack50', 'pack100'] as const;
