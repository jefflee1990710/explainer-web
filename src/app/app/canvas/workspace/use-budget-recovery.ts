'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import type { CanvasNode, CanvasEdge } from '@/model/canvas';
import type { CanvasModelSpec } from '@/model/canvas-model';
import type { CanvasFlowRunDto } from '@/model/canvas-dto';
import { track } from '@/presentation/components/analytics/track';
import { reducedScope, scopeCost, terminalBudget, type BudgetIssue, type BudgetRecovery } from './budget-recovery';

export function useBudgetRecovery(initial: CanvasFlowRunDto | undefined, nodes: CanvasNode[], edges: CanvasEdge[], models: readonly CanvasModelSpec[]) {
  const [terminal, setTerminal] = useState(() => terminalBudget(initial));
  const [blocked, setBlocked] = useState<BudgetRecovery | null>(null);
  const [dismissed, setDismissed] = useState<string>();
  const recovery = blocked ?? (terminal?.runId !== dismissed ? terminal : null);
  const refreshBudget = useCallback((run?: CanvasFlowRunDto) => setTerminal(terminalBudget(run)), []);
  const closeBudget = () => {
    setDismissed(terminal?.runId);
    setBlocked(null);
  };

  // Arm on a real rejection; proposals and opening the composer do not change costs.
  const attempt = useRef<{ ids: string[]; cost: number; optimized: boolean } | null>(null);
  useEffect(() => {
    if (recovery) {
      const cost = scopeCost(recovery.ids, nodes, edges, models);
      attempt.current = cost === null ? null : { ids: recovery.ids, cost, optimized: false };
    }
  }, [recovery, nodes, edges, models]);
  useEffect(() => {
    const previous = attempt.current;
    if (!previous || previous.optimized || recovery) return;
    if (reducedScope(previous.cost, scopeCost(previous.ids, nodes, edges, models))) {
      previous.optimized = true;
      track('workflow_budget_optimized');
    }
  }, [recovery, nodes, edges, models]);
  const accepted = (ids: string[]) => {
    const previous = attempt.current;
    if (!previous || !previous.ids.every(id => ids.includes(id))) return;
    attempt.current = null;
    if (previous.optimized && reducedScope(previous.cost, scopeCost(previous.ids, nodes, edges, models))) {
      track('workflow_retry_after_optimization');
    }
  };
  const handleFailure = (failure: { error: string; budgetIssue?: BudgetIssue }, ids: string[]) => {
    if (!failure.budgetIssue) return false;
    setBlocked({ issue: failure.budgetIssue, ids });
    return true;
  };
  return { recovery, terminal, closeBudget, refreshBudget, accepted, handleFailure };
}
