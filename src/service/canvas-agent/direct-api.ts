import { generateText, type ModelMessage } from 'ai';
import { z } from 'zod';
import { canvasAgentModel } from './model';
import type { CanvasAgentGenerate } from './loop';

// Keep execution under our control so approval tools stop the turn immediately.
export const directGenerate: CanvasAgentGenerate = async ({ system, messages, tools = {}, maxSteps }) => {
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
  for (let step = 0; step < maxSteps; step++) {
    const result = await generateText({
      model, system, messages: history, tools: definitions,
      maxRetries: 0, maxOutputTokens: 8192,
      abortSignal: AbortSignal.timeout(60_000),
    });
    if (!result.toolCalls.length) return { text: result.text.trim(), endedOnToolCalls: false };
    // Preserve provider metadata, including signed thought and function-call parts.
    history.push(...result.response.messages);
    for (const call of result.toolCalls) {
      let output: unknown;
      try {
        const handler = tools[call.toolName];
        if (!handler?.execute) throw new Error('Unknown tool');
        const args = (handler.inputSchema as z.ZodType).parse(call.input);
        output = await handler.execute(args, { toolCallId: call.toolCallId, messages: history, context: {} });
      } catch (error) {
        output = { error: error instanceof Error ? error.message : 'Tool failed' };
      }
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
