import type { CanvasAgentOp } from '@/model/canvas-agent';

// Keep passwords, prompt values and runtime payloads out of proposed scope.
export function describeChange(op: CanvasAgentOp, zh: boolean): string {
  switch (op.kind) {
    case 'add_node': return `+ ${op.node.data.label || op.node.type} (${op.node.id})`;
    case 'remove_node': return `− ${zh ? '節點' : 'Node'} ${op.nodeId}`;
    case 'update_node': return `~ ${op.nodeId} · ${Object.keys(op.patch).join(', ')}`;
    case 'move_node': return `${zh ? '移動' : 'Move'} ${op.nodeId}`;
    case 'mark_stale': return `${zh ? '輸出已過期' : 'Stale output'} · ${op.nodeIds.join(', ')}`;
    case 'add_edge': return `+ ${op.edge.source} → ${op.edge.target} (${op.edge.targetHandle})`;
    case 'remove_edge': return `− ${zh ? '連線' : 'Link'} ${op.edgeId}`;
    case 'add_group': return `+ ${op.group.title} (${op.group.id})`;
    case 'remove_group': return `− ${zh ? '群組' : 'Group'} ${op.groupId}`;
    case 'update_group': return `~ ${op.groupId} · ${Object.keys(op.patch).join(', ')}`;
  }
}
