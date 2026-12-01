import type { CanvasNode } from '@/model/canvas';
import { isDirectorPlannerNode, readPlannerParams } from '@/service/canvas/directors/explainer-planner';

// Classify provider/worker text locally; never send raw errors, stack traces or job URLs to the model.
export function runtimeDiagnosis(node: CanvasNode) {
  const data = node.data;
  const plan = isDirectorPlannerNode(node) ? readPlannerParams(node) : undefined;
  const planning = plan?.planStatus === 'failed' || plan?.planStatus === 'planning';
  const upload = data.mediaUpload;
  const rawStage = data.toolParams?.planStage;
  const planStage = plan?.planStatus === 'planning' && (rawStage === 'locks' || rawStage === 'prompts') ? rawStage : plan?.planStatus;
  const stage = upload ? `upload:${upload.phase}` : planning ? `planning:${planStage}` : data.status ?? 'idle';
  if (!stage.endsWith('failed')) {
    const active = planning || stage === 'queued' || stage === 'running' || stage === 'upload:uploading';
    return active ? { stage, recovery: 'Wait for this active step to finish before retrying.' } : { stage };
  }
  const error = (upload?.error ?? (planning ? plan?.planError : data.lastError) ?? '').slice(0, 8192);
  const diagnoses = [
    [/timeout|timed out|temporarily|\b50[234]\b/i, 'Provider timeout or temporary outage', 'Retry the failed step manually after a short wait.'],
    [/quota|credit|insufficient funds|billing/i, 'Insufficient credits or quota', 'Check the available balance before retrying.'],
    [/rate.limit|\b429\b/i, 'Rate limited', 'Wait before retrying this step.'],
    [/moderation|safety|content policy/i, 'Content rejected', 'Review the prompt and reference media before retrying.'],
    [/missing|required|invalid input|unsupported|duration|no audio/i, 'Input rejected', 'Inspect the inputs, connections and media constraints.'],
  ] as const;
  const match = diagnoses.find(([pattern]) => pattern.test(error));
  return { stage, error: match?.[1] ?? 'Failure cause unknown', recovery: match?.[2] ?? (upload ? 'Check the file and upload it again.' : planning ? 'Review the director settings and retry planning manually.' : 'Check upstream inputs and the failed card before retrying manually.') };
}
