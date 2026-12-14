'use client';

import { createContext, useContext } from 'react';
import { useViewportStore } from '@xyflow/react';
import { create } from 'zustand';

export type NodeMode = 'compact' | 'standard' | 'expanded';
export type NodePreference = 'auto' | NodeMode;

// Local view preference only. Keep collaborative graph data untouched.
export const useNodePreference = create<{ mode: NodePreference }>(() => ({ mode: 'auto' }));
export const NodeDisplayContext = createContext<NodeMode>('standard');
export const useNodeDisplay = () => useContext(NodeDisplayContext);

// Return a primitive so panning and zooming within a band skip card renders.
export function useResolvedNodeDisplay() {
  const mode = useNodePreference(state => state.mode);
  return useViewportStore<NodeMode>(({ transform: [, , zoom] }) =>
    mode !== 'auto' ? mode : zoom < 0.6 ? 'compact' : zoom >= 1.25 ? 'expanded' : 'standard',
  );
}
