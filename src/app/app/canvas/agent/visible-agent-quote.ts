import type { CanvasAgentMessageDto } from '@/model/canvas-agent';

// Older replies can repeat the quote in prose. Never rewrite user prompts or unrelated scripts.
export function visibleAgentQuote(message: Pick<CanvasAgentMessageDto, 'role' | 'text' | 'executionQuote'> & {
  activity?: { labels: readonly string[] } | null;
}) {
  const { text, role, executionQuote, activity } = message;
  if (activity?.labels.includes('quote_plan') && !executionQuote) return text;
  if (role !== 'assistant' || !(executionQuote || activity?.labels.some(label =>
    label === 'request_execution' || label === 'estimate_workflow_cost'))) return text;
  return text.replace(/(?:US\$|\$|USD)\s*\d+(?:,\d{3})*(?:\.\d+)?|(?<![\d,])\d+(?:,\d{3})*(?:\.\d+)?\s*(?:USD\b|credits?\b|美元|美金|點數)/gi, '—');
}
