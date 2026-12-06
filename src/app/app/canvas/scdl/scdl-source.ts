import { encodeScdl } from '@/service/canvas/core/scdl/codec';
import type { CanvasAgentGraph } from '@/model/canvas-agent';

// Format canonical XML only. Scalar contents (including newlines and spaces) stay intact.
export function formattedScdl(graph: CanvasAgentGraph) {
  let depth = 0;
  const elements = encodeScdl(graph).match(/<(string|number|boolean)>[\s\S]*?<\/\1>|<[^>]+>/g) ?? [];
  return elements.map(element => {
    if (element.startsWith('</')) depth--;
    const line = '  '.repeat(depth) + element;
    if (!element.startsWith('</') && !element.endsWith('/>') && !element.includes('</')) depth++;
    return line;
  }).join('\n');
}
