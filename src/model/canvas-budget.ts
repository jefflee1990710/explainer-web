export type CanvasBudgetIssue = {
  requiredUsd: number;
  availableUsd: number;
  canvasRemainingUsd?: number;
  nodeLimitUsd?: number;
  unbounded?: boolean;
};

// Missing fields leave the corresponding execution limit disabled.
export type CanvasBudget = { projectUsd?: number; flowUsd?: number; nodeUsd?: number };
