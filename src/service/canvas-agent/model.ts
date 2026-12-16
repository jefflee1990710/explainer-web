// Canvas chat and visual inspection use Hydrogen through Google AI Studio Interactions.
import { createGoogleGenerativeAI } from "@ai-sdk/google";

export const CANVAS_AGENT_MODEL_ID = "gemini-4-hydrogen";

type CanvasAgentModelDeps = {
  fetch?: typeof fetch;
  apiKey?: string;
};

export function canvasAgentModel(deps?: CanvasAgentModelDeps) {
  const apiKey = (deps?.apiKey ?? process.env.GOOGLE_GENERATIVE_AI_API_KEY ?? "").trim();
  if (!apiKey) throw new Error("尚未設定 GOOGLE_GENERATIVE_AI_API_KEY");
  return createGoogleGenerativeAI({ apiKey, fetch: deps?.fetch }).interactions(CANVAS_AGENT_MODEL_ID);
}
