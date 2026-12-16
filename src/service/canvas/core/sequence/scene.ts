import type { CanvasEdge, CanvasNode } from '@/model/canvas';
import { SEQUENCE_ASPECTS, SEQUENCE_LIMITS, SEQUENCE_MODEL_ID } from '@/model/canvas-sequence';
import { parseKeepRanges } from '../edit-ranges';
import { currentMediaMeta } from '../media-meta';
import { defaultSequence, edgeSrc, SEQUENCE_PORTS, sequenceItemId } from './document';

// Keep the report and its consumers intact. All shots reference one source wire.
export function createSceneSequence(nodes: CanvasNode[], edges: CanvasEdge[], id: string, nodeId: string, edgeId: string, isZh = false) {
  const report = nodes.find(n => n.id === id);
  const input = edges.find(e => e.target === id && e.targetHandle === 'video');
  const source = nodes.find(n => n.id === input?.source);
  if (!input || !source || report?.data.modelId !== 'ffmpeg:scene-detect' || report.data.status !== 'completed' ||
      (report.data.staleOutputUrl && report.data.staleOutputUrl === report.data.outputUrl)) {
    return { error: isZh ? '請重新執行切鏡偵測' : 'Run scene detection again.' };
  }
  let ranges;
  try { ranges = parseKeepRanges(report.data.text ?? '', Infinity); }
  catch { return { error: isZh ? '無法讀取切鏡區間' : 'Invalid scene ranges.' }; }
  const { videoClips, maxTotalSec } = SEQUENCE_LIMITS;
  if (ranges.length > videoClips || ranges.at(-1)!.end > maxTotalSec) {
    return { error: isZh ? `時間線最多 ${videoClips} 段、${maxTotalSec} 秒` : `Sequence supports up to ${videoClips} shots and ${maxTotalSec} seconds.` };
  }
  const wire: CanvasEdge = { ...input, id: edgeId, target: nodeId, targetHandle: SEQUENCE_PORTS.video };
  const meta = currentMediaMeta(source);
  const aspect = meta?.width && meta.height ? `${meta.width}:${meta.height}` : source.data.aspectRatio ?? '16:9';
  const ratio = (s: string) => { const [w, h] = s.split(':').map(Number); return w / h; };
  const distance = (s: string) => Math.abs(ratio(s) - ratio(aspect));
  const seq = defaultSequence(SEQUENCE_ASPECTS.reduce((a, b) => distance(a) < distance(b) ? a : b));
  seq.tracks.video = ranges.map(({ start, end }) => ({
    id: sequenceItemId('clip'), ref: edgeId, src: edgeSrc(wire), inSec: start, outSec: end, speed: 1,
  }));
  const sequence: CanvasNode = {
    id: nodeId, type: 'model', position: { x: report.position.x + 400, y: report.position.y },
    data: { modelId: SEQUENCE_MODEL_ID, presetId: 'sequence', status: 'idle', toolParams: { sequence: seq } },
  };
  return { nodes: [...nodes, sequence], edges: [...edges, wire] };
}
