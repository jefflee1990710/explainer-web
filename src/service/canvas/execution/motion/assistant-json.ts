import { generateText, Output } from 'ai';
import { motionGenerationSchema } from '../../core/motion/scene';
import { canvasAgentModel } from '@/service/canvas-agent/model';

// Share Assistant's provider and transport retry policy, but never its tools or chat history.
export async function assistantJson(prompt: string, images: string[], inputLimit: number, outputLimit: number, scene = false) {
  const result = await generateText({
    model: canvasAgentModel(), output: scene ? Output.object({ schema: motionGenerationSchema }) : Output.json(), maxRetries: 2,
    timeout: { totalMs: 120_000 }, maxOutputTokens: outputLimit,
    providerOptions: { google: { thinkingConfig: { thinkingLevel: 'low' } } },
    messages: [{ role: 'user', content: [
      { type: 'text', text: prompt },
      ...images.map(image => ({ type: 'image' as const, image: new URL(image) })),
    ] }],
  });
  if (result.finishReason === 'length') throw Error('Scene response truncated. Reduce the number of elements or split the scene.');
  if (result.finishReason !== 'stop') throw Error(`Incomplete scene response: ${result.finishReason}`);
  // Check aggregate usage including reasoning; never log the prompt, images or model response.
  for (const [name, count, limit] of [
    ['input', result.usage.inputTokens, inputLimit], ['output', result.usage.outputTokens, outputLimit],
  ] as const) {
    if (!Number.isSafeInteger(count) || !count || count < 0) throw Error(`Missing or invalid Gemini ${name} token count`);
    if (count > limit) throw Error(`Gemini ${name} token budget exceeded (${count}/${limit})`);
  }
  if (Buffer.byteLength(result.text) > outputLimit * 8) throw Error('Scene response exceeds size limit');
  return result.output;
}
