import { createGoogleGenerativeAI } from '@ai-sdk/google';

// Pin all assistant tasks to Google AI Studio, independent of node and Director settings.
export const CANVAS_AGENT_MODEL_ID = 'gemini-3.8-flash';

export function canvasAgentModel(deps?: { fetch?: typeof fetch; apiKey?: string }) {
  const apiKey = deps?.apiKey?.trim() ??
    (process.env.GOOGLE_GENERATIVE_AI_API_KEY?.trim() || process.env.GOOGLE_API_KEY?.trim());
  if (!apiKey) throw new Error('Scro Assistant requires GOOGLE_GENERATIVE_AI_API_KEY or GOOGLE_API_KEY');
  return createGoogleGenerativeAI({ apiKey, fetch: deps?.fetch }).chat(CANVAS_AGENT_MODEL_ID);
}
