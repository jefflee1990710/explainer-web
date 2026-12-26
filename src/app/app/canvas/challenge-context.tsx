'use client';

import { createContext, type ReactNode } from 'react';

// Only pass the campaign state to Canvas, not the server-side rules or configuration.
export const ChallengeOpen = createContext(false);

export function ChallengeProvider({ open, children }: { open: boolean; children: ReactNode }) {
  return <ChallengeOpen value={open}>{children}</ChallengeOpen>;
}
