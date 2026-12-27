import assert from 'node:assert/strict';
import test from 'node:test';
import { visibleAgentQuote } from './visible-agent-quote';

test('assistant quote amounts stay hidden in prose without rewriting ordinary scripts', () => {
  const text = 'Run 2 nodes: US$0.145, 0.3 美元, USD 12, 1.5 credits.';
  const activity = { labels: ['estimate_workflow_cost'] };
  assert.equal(visibleAgentQuote({ role: 'assistant', text, activity }), 'Run 2 nodes: —, —, —, —.');
  assert.equal(visibleAgentQuote({ role: 'assistant', text, activity: {labels:['estimate_workflow_cost','quote_plan']} }),text);
  assert.equal(visibleAgentQuote({ role: 'assistant', text }), text);
  assert.equal(visibleAgentQuote({ role: 'user', text, activity }), text);
});
