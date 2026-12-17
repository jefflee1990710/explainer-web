import { generateText, streamText, type ModelMessage } from 'ai';
import { z } from 'zod';
import { canvasAgentModel } from './model';
import type { CanvasAgentGenerate } from './loop';

// Keep execution under our control so approval tools stop the turn immediately.
export const directGenerate: CanvasAgentGenerate = async ({ system, messages, tools = {}, maxSteps, onText, onProgress, signal }) => {
  const history: ModelMessage[] = messages.map(message => message.role === 'user'
    ? { role: 'user', content: message.content }
    : { role: 'assistant', content: typeof message.content === 'string' ? message.content
      : message.content.filter(part => part.type === 'text').map(part => part.text).join('\n') });
  const definitions = Object.fromEntries(Object.entries(tools).map(([name, definition]) => {
    const { execute: _execute, ...declaration } = definition;
    void _execute;
    return [name, declaration];
  }));
  const model = canvasAgentModel();
  const infer = async () => {
      const options = {
        model, system, messages: history, tools: definitions,
        maxRetries: 0, maxOutputTokens: 16_384,
        abortSignal: signal, timeout: { totalMs: 300_000 },
      };
      if (!onText) return generateText(options);
      onText('');
      // Include connection time and retry backoff in the first-output budget.
      const first = new AbortController();
      const timer = setTimeout(() => first.abort(new Error('Assistant first output timeout')), 120_000);
      const abortSignal = signal ? AbortSignal.any([first.signal, signal]) : first.signal;
      try {
        const stream = streamText({ ...options, abortSignal, streamRetries: 0,
          // fullStream handles failures below without logging raw provider requests.
          onError: () => {},
          timeout: { ...options.timeout, chunkMs: 90_000 } });
        let text = '';
        for await (const part of stream.fullStream) {
          if (part.type === 'error') throw part.error;
          if (part.type === 'abort') throw abortSignal.reason ?? new Error(part.reason ?? 'Assistant stream interrupted');
          if (((part.type === 'text-delta' || part.type === 'reasoning-delta') && part.text) ||
              (part.type === 'tool-input-delta' && part.delta) || part.type === 'tool-call') clearTimeout(timer);
          if (part.type === 'text-delta') {
            text += part.text;
            onText(text);
          }
        }
        return { text: await stream.text, toolCalls: await stream.toolCalls, finishReason: await stream.finishReason,
          response: { messages: await stream.responseMessages } };
      } finally {
        clearTimeout(timer);
      }
  };
  for (let step = 0; step < maxSteps; step++) {
    signal?.throwIfAborted();
    const result = await infer();
    if (!result.toolCalls.length) return { text: result.text.trim(), endedOnToolCalls: false };
    // Gemini may emit partial tool calls before a stream fails or is truncated.
    if (result.finishReason !== 'tool-calls' && result.finishReason !== 'stop') {
      throw new Error('Incomplete assistant tool response');
    }
    // Preserve provider metadata, including signed thought and function-call parts.
    history.push(...result.response.messages);
    for (const call of result.toolCalls) {
      signal?.throwIfAborted();
      let output: unknown;
      try {
        const handler = tools[call.toolName];
        if (!handler?.execute) throw new Error('Unknown tool');
        const args = (handler.inputSchema as z.ZodType).parse(call.input);
        onProgress?.(call.toolName);
        output = await handler.execute(args, { abortSignal: signal, toolCallId: call.toolCallId, messages: history, context: {} });
      } catch (error) {
        output = { error: error instanceof Error ? error.message : 'Tool failed' };
      }
      signal?.throwIfAborted();
      history.push({ role: 'tool', content: [{ type: 'tool-result', toolCallId: call.toolCallId,
        toolName: call.toolName, output: { type: 'json', value: JSON.parse(JSON.stringify(output ?? null)) } }] });
      if (call.toolName === 'ask_user' || call.toolName === 'request_execution') {
        return { text: result.text.trim(), endedOnToolCalls: true };
      }
    }
    if (step === maxSteps - 1) return { text: result.text.trim(), endedOnToolCalls: true };
  }
  return { text: '', endedOnToolCalls: true };
};
