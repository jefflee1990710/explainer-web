'use client';

import type { CanvasEdge, CanvasNode } from '@/model/canvas';
import type { CanvasAgentMessageDto } from '@/model/canvas-agent';
import { CanvasUpdateAffected } from '../canvas-update-affected';

// Reuse the paid confirmation and live dependency plan after applied assistant edits.
export function CanvasAgentRunAffected({ message, nodes, edges, isZh, disabled, onRun }: {
  message: CanvasAgentMessageDto;
  nodes: readonly CanvasNode[];
  edges: readonly CanvasEdge[];
  isZh: boolean;
  disabled: boolean;
  onRun: (nodeIds: string[]) => Promise<void>;
}) {
  const changesInputs = message.ops?.some(op =>
    op.kind === 'add_node' || op.kind === 'update_node' || op.kind === 'remove_node' ||
    op.kind === 'add_edge' || op.kind === 'remove_edge' || op.kind === 'mark_stale');
  if (message.role !== 'assistant' || message.undone || message.proposal || !changesInputs) return null;

  return <div className="ml-8">
    <CanvasUpdateAffected
      isZh={isZh}
      nodes={nodes}
      edges={edges}
      disabled={disabled}
      label={isZh ? '執行新建及過期節點' : 'Run new & outdated nodes'}
      onRun={onRun}
    />
  </div>;
}
