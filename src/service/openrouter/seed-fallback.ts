import { ArgolinkMediaHttpError } from "@/service/argolink/seed-media";
import { argolinkSeedModel, SEED_IMAGE_MODELS, seedVideoCapabilities } from "@/service/argolink/seed-capabilities";
import { ACCOUNT_IMAGE_SNAPSHOT, ACCOUNT_VIDEO_SNAPSHOT } from "./account-media-models";

// Intersect real provider catalogs, not prefixes: MAGI-2 has no OpenRouter listing.
export function sharedSeedOpenRouterModel(model: string, kind: "image" | "video"): string | undefined {
  const seed = argolinkSeedModel(model);
  if (!seed || (kind === "image" ? !SEED_IMAGE_MODELS.includes(seed) : !seedVideoCapabilities(seed))) return undefined;
  const catalog = kind === "image" ? ACCOUNT_IMAGE_SNAPSHOT : ACCOUNT_VIDEO_SNAPSHOT;
  return catalog.find(row => argolinkSeedModel(row.id) === seed)?.id;
}

// Only explicit pre-accept capacity failures permit another paid submission.
export function canFallbackFromArgolink(error: unknown): boolean {
  if (!(error instanceof ArgolinkMediaHttpError) || error.operation !== "submit") return false;
  const evidence = JSON.stringify(error.payload);
  if (/"(?:request_id|task_id|generation_id|requestId|taskId|generationId|id)"\s*:\s*(?:"[^"\s]+"|\d+)|"(?:url|b64_json)"\s*:|"status"\s*:\s*"(?:queued|pending|processing|running|completed|succeeded)"/i.test(evidence)) return false;
  if (/moderat|safety|sensitive|nsfw|content.?policy|privacy|validat|invalid|unauthor|forbidden|permission|api.?key|insufficient|billing|credit|quota/i.test(evidence)) return false;
  if (error.status === 429) return true;
  return [502, 503, 504].includes(error.status) && /service[\s_-]*(?:temporarily[\s_-]*)?unavailable|temporarily[\s_-]*unavailable|overloaded|no available (?:provider|upstream)/i.test(evidence);
}
