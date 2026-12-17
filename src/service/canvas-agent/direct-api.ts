import { generateText, streamText, type ModelMessage, type ToolCallPart } from 'ai';
import { z } from 'zod';
import { canvasAgentModel } from './model';
import type { CanvasAgentGenerate } from './loop';

// Same-model retries before any output; the SDK honours retry-after headers.
const MAX_RETRIES = 2;
// Third identical consecutive call in one turn is skipped instead of executed.
const MAX_IDENTICAL_CALLS = 2;
const LAST_STEP_NOTE = 'This is your last step: tools will not run. Reply with what you changed, what is left and what to do next.';

// Keep execution under our control so approval tools stop the turn immediately.
export const directGenerate: CanvasAgentGenerate = async ({ system, messages, tools = {}, maxSteps, parallelTools, reasoning = 'low', onText, onProgress, signal }) => {
  // Assistant turns from chat history may carry images; tool-call parts must survive continuation.
  const history = messages.map(message => message.role === 'assistant' && Array.isArray(message.content)
    ? { ...message, content: message.content.filter(part => part.type !== 'image' && part.type !== 'file') }
    : message) as ModelMessage[];
  const definitions = Object.fromEntries(Object.entries(tools).map(([name, definition]) => {
    const { execute: _execute, ...declaration } = definition;
    void _execute;
    return [name, declaration];
  }));
  const model = canvasAgentModel();
  const infer = async (last: boolean) => {
      const options = {
        model, system, tools: definitions,
        messages: last && history.at(-1)?.role === 'tool' ? [...history, { role: 'user' as const, content: LAST_STEP_NOTE }] : history,
        ...(last ? { toolChoice: 'none' as const } : {}),
        // generateContent reads thinkingConfig; a top-level thinkingLevel only applies to Interactions.
        providerOptions: { google: { thinkingConfig: { thinkingLevel: reasoning } } },
        maxRetries: MAX_RETRIES, maxOutputTokens: 16_384,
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
  // Run one call; tool failures become results the model can read.
  const execute = async (call: Pick<ToolCallPart, 'toolCallId' | 'toolName' | 'input'>) => {
    try {
      const handler = tools[call.toolName];
      if (!handler?.execute) throw new Error('Unknown tool');
      const args = (handler.inputSchema as z.ZodType).parse(call.input);
      onProgress?.(call.toolName);
      return await handler.execute(args, { abortSignal: signal, toolCallId: call.toolCallId, messages: history, context: {} });
    } catch (error) {
      return { error: error instanceof Error ? error.message : 'Tool failed' };
    }
  };
  let lastCall = '';
  let repeats = 0;
  for (let step = 0; step < maxSteps; step++) {
    signal?.throwIfAborted();
    const last = step === maxSteps - 1;
    const result = await infer(last);
    if (!result.toolCalls.length) {
      return { text: result.text.trim(), endedOnToolCalls: last && step > 0, messages: [...history, ...result.response.messages] };
    }
    // Gemini may emit partial tool calls before a stream fails or is truncated.
    if (result.finishReason !== 'tool-calls' && result.finishReason !== 'stop') {
      throw new Error('Incomplete assistant tool response');
    }
    // Preserve provider metadata, including signed thought and function-call parts.
    history.push(...result.response.messages);
    // Consecutive read-only calls run together; any other call runs alone, in order.
    const batches: (typeof result.toolCalls)[] = [];
    for (const call of result.toolCalls) {
      const previous = batches.at(-1);
      if (previous && parallelTools?.has(call.toolName) && parallelTools.has(previous[0]!.toolName)) previous.push(call);
      else batches.push([call]);
    }
    for (const batch of batches) {
      signal?.throwIfAborted();
      const outputs = await Promise.all(batch.map(call => {
        const signature = `${call.toolName}:${JSON.stringify(call.input)}`;
        repeats = signature === lastCall ? repeats + 1 : 0;
        lastCall = signature;
        return repeats >= MAX_IDENTICAL_CALLS
          ? { error: 'Skipped a repeated identical call. Use the earlier result, change the arguments or ask the user.' }
          : execute(call);
      }));
      signal?.throwIfAborted();
      batch.forEach((call, index) => history.push({ role: 'tool', content: [{ type: 'tool-result', toolCallId: call.toolCallId,
        toolName: call.toolName, output: { type: 'json', value: JSON.parse(JSON.stringify(outputs[index] ?? null)) } }] }));
      const approval = batch.find(call => call.toolName === 'ask_user' || call.toolName === 'request_execution');
      if (approval) return { text: result.text.trim(), endedOnToolCalls: true, messages: history };
    }
  }
  return { text: '', endedOnToolCalls: true, messages: history };
};
