// Only trusted jobs from this exact flow may replace approved output values.
import type { CanvasNode, CanvasEdge, CanvasJob, CanvasNodeData } from '@/model/canvas';
const runtimeKeys = ['status', 'lastJobId', 'lastError', 'lastCostUsd'] as const;
const outputKeys = ['text', 'outputUrl', 'outputKind', 'staleOutputUrl', 'outputMeta', 'motionArtwork', 'outputClearedAt'] as const;
export function executionSettings(nodes: readonly CanvasNode[], edges: readonly CanvasEdge[], outputNodeIds: readonly string[] = [], jobs: readonly CanvasJob[] = []): string {
  return JSON.stringify({nodes:nodes.map(n=>{
    const data={...n.data};
    if(n.type==='model' && outputNodeIds.includes(n.id)) {
      for (const key of runtimeKeys) delete data[key];
      const job = jobs.find(j => j.nodeId === n.id && j._id.toHexString() === n.data.lastJobId);
      const original = job?.inputSnapshot.executionNodeData as CanvasNodeData | undefined;
      if (job && original) {
        const expected = {...original, ...(job.outputNodePatch ?? {})};
        if (job.status === 'completed') delete expected.staleOutputUrl;
        // A mismatch remains in the fingerprint and fails closed, including manual text edits.
        for (const key of outputKeys) {
          if (JSON.stringify(data[key]) !== JSON.stringify(expected[key])) return {id:n.id, invalidOutputProvenance:true};
          if (original[key] === undefined) delete data[key];
          else (data as Record<string, unknown>)[key] = original[key];
        }
      }
    }
    return {id:n.id,type:n.type,data};
  }),edges});
}
