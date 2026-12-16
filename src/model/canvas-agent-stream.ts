// Draft text is provisional; only the result carries committed graph changes.
export type CanvasAgentStreamEvent<Result> =
  | { type: 'text'; text: string }
  | { type: 'result'; result: Result };
