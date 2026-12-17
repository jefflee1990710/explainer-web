import { generateText, streamText, type ModelMessage } from 'ai';
import { z } from 'zod';
import { canvasChatModels } from './model';
import { APICallError, TypeValidationError, JSONParseError } from 'ai';
import type { CanvasAgentGenerate } from './loop';

// Only retry the inference step. Tool execution stays outside this boundary.
function recoverable(error: unknown) {
  // Invalid provider output is safe to retry: no tools from this inference ran yet.
  if (TypeValidationError.isInstance(error) || JSONParseError.isInstance(error)) return true;
  if (APICallError.isInstance(error)) return error.isRetryable || [408, 429, 500, 502, 503, 504].includes(error.statusCode ?? 0) ||
    (error.statusCode === 400 && /no available accounts|Missing required parameter: 'input\[\d+\]\.id'|Unable to download content from the provided URL before the timeout/i.test(error.message));
  return error instanceof Error && (['TimeoutError', 'AbortError', 'AI_NoOutputGeneratedError'].includes(error.name) ||
    /timeout|timed out|stream interrupted|upstream_error|server_error|fetch failed|terminated|ECONNRESET/i.test(error.message));
}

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
  const models = canvasChatModels();
  let index = 0;
  const infer = async (remaining: number) => {
      const options = {
        model: models[index], system, messages: history, tools: definitions,
        maxRetries: 0, maxOutputTokens: 16_384,
        abortSignal: signal, timeout: { totalMs: remaining },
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
        return { text: await stream.text, toolCalls: await stream.toolCalls,
          response: { messages: await stream.responseMessages } };
      } finally {
        clearTimeout(timer);
      }
  };
  for (let step = 0; step < maxSteps; step++) {
    const deadline = Date.now() + 300_000;
    let result: Awaited<ReturnType<typeof infer>>;
    for (;;) {
      signal?.throwIfAborted();
      try {
        result = await infer(Math.max(1, deadline - Date.now()));
        break;
      } catch (error) {
        signal?.throwIfAborted();
        if (!recoverable(error) || index + 1 >= models.length || Date.now() >= deadline) throw error;
        console.warn('[canvas-agent] fallback', models[index].modelId, models[index + 1].modelId);
        index++;
      }
    }
    if (!result.toolCalls.length) return { text: result.text.trim(), endedOnToolCalls: false };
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
