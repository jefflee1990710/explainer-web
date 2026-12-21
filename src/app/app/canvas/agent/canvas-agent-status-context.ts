'use client';

import { createContext } from 'react';
import type { NodeIndex } from '../node-navigator';

// Share the navigator's live state without mutating the assistant's editable graph.
export const CanvasAgentStatusContext = createContext<NodeIndex['statuses'] | null>(null);
