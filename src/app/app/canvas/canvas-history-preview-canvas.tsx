import type { CanvasRevisionView } from '@/model/canvas-history';

const CARD_W = 220;
const CARD_H = 86;
const NODE_STROKE: Record<string, string> = {
  media: '#38bdf8', prompt: '#c6f24b', model: '#f59e0b', character: '#c6f24b', settings: '#94a3b8',
};
const GROUP_HEX: Record<string, string> = {
  lime: '#c6f24b', sky: '#38bdf8', violet: '#a78bfa', amber: '#f59e0b', rose: '#fb7185', slate: '#94a3b8',
};

function clip(value: string, max: number): string {
  const clean = value.replace(/\s+/g, ' ').trim();
  return clean.length > max ? `${clean.slice(0, max - 1)}…` : clean;
}

// Read-only fit of one version: cards, wires, and group frames, with no editor controls.
export function CanvasHistoryPreviewCanvas({ view, emptyLabel }: { view: CanvasRevisionView; emptyLabel: string }) {
  if (!view.nodes.length) return <p className="grid h-full place-items-center text-sm text-white/55">{emptyLabel}</p>;
  const byId = new Map(view.nodes.map((node) => [node.id, node]));
  const frames = view.groups.flatMap((group) => {
    const members = group.nodeIds.map((id) => byId.get(id)).filter((node) => node !== undefined);
    if (!members.length) return [];
    const minX = Math.min(...members.map((node) => node.x)) - 28;
    const minY = Math.min(...members.map((node) => node.y)) - 72;
    const maxX = Math.max(...members.map((node) => node.x + CARD_W)) + 28;
    const maxY = Math.max(...members.map((node) => node.y + CARD_H)) + 28;
    return [{ ...group, x: minX, y: minY, width: maxX - minX, height: maxY - minY }];
  });
  const boxes = [
    ...view.nodes.map((node) => ({ x: node.x, y: node.y, width: CARD_W, height: CARD_H })),
    ...frames.map((frame) => ({ x: frame.x, y: frame.y, width: frame.width, height: frame.height })),
  ];
  const minX = Math.min(...boxes.map((box) => box.x)) - 64;
  const minY = Math.min(...boxes.map((box) => box.y)) - 64;
  const width = Math.max(...boxes.map((box) => box.x + box.width)) - minX + 64;
  const height = Math.max(...boxes.map((box) => box.y + box.height)) - minY + 64;
  return <div className="h-full w-full overflow-hidden rounded-xl border border-white/10 bg-[#090c12]" aria-label={view.title}>
    <svg viewBox={`${minX} ${minY} ${width} ${height}`} className="h-full w-full" role="img">
      <defs>
        <pattern id="history-preview-dots" width="22" height="22" patternUnits="userSpaceOnUse">
          <circle cx="1.2" cy="1.2" r="1.1" fill="#262e3e" />
        </pattern>
      </defs>
      <rect x={minX} y={minY} width={width} height={height} fill="url(#history-preview-dots)" />
      {frames.map((frame) => <g key={frame.id}>
        <rect x={frame.x} y={frame.y} width={frame.width} height={frame.height} rx="16" fill="#12161f" fillOpacity="0.72" stroke={GROUP_HEX[frame.color] ?? GROUP_HEX.slate} strokeDasharray="7 5" />
        <text x={frame.x + 16} y={frame.y + 28} fill={GROUP_HEX[frame.color] ?? GROUP_HEX.slate} fontSize="13" fontWeight="700">{clip(frame.title, 42)}</text>
      </g>)}
      {view.edges.map((edge) => {
        const source = byId.get(edge.source);
        const target = byId.get(edge.target);
        if (!source || !target) return null;
        return <line key={edge.id} x1={source.x + CARD_W} y1={source.y + CARD_H / 2} x2={target.x} y2={target.y + CARD_H / 2} stroke="#c6f24b" strokeWidth="2" />;
      })}
      {view.nodes.map((node) => {
        const stroke = NODE_STROKE[node.type] ?? NODE_STROKE.settings;
        return <g key={node.id}>
          <rect x={node.x} y={node.y} width={CARD_W} height={CARD_H} rx="12" fill="#12161f" stroke={stroke} />
          <rect x={node.x} y={node.y} width="4" height={CARD_H} fill={stroke} />
          {node.imageUrl ? <image href={node.imageUrl} x={node.x + CARD_W - 62} y={node.y + 14} width="48" height="58" preserveAspectRatio="xMidYMid slice" /> : null}
          <text x={node.x + 16} y={node.y + 32} fill="#f4f7fb" fontSize="14" fontWeight="700">{clip(node.label, node.imageUrl ? 16 : 24)}</text>
          {node.detail ? <text x={node.x + 16} y={node.y + 56} fill="#9aa6b8" fontSize="12">{clip(node.detail, node.imageUrl ? 18 : 28)}</text> : null}
        </g>;
      })}
    </svg>
  </div>;
}
