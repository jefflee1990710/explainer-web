// Shared types for the Scro canvas agent (chat dock below /app/canvas).
// Zero runtime dependencies on `@/service/*` or `@/dao`, so Client Components can import it.

import type { CanvasEdge, CanvasGroup, CanvasNode, CanvasNodeData } from "@/model/canvas";

export const CANVAS_AGENT_LANGUAGES = ["zh-Hant", "yue", "en", "zh-Hans", "ja", "ko"] as const;
export type CanvasAgentExecutionRequest = { nodeIds: string[]; mode: 'run' | 'rerun' };
export type CanvasAgentExecutionQuote = {
  id: string;
  request: CanvasAgentExecutionRequest;
  expiresAt: string;
  fingerprint: string;
  nodes: { id: string; label: string; costUsd: number | null; willRun: boolean; tokenRates?: import('./canvas').CanvasTextTokenRates }[];
  totalUsd: number;
  unknownPrice: boolean;
  blockers: string[];
};

export type CanvasAgentLanguage = (typeof CANVAS_AGENT_LANGUAGES)[number];

export const CANVAS_AGENT_LANGUAGE_LABELS: Record<CanvasAgentLanguage, string> = {
  "zh-Hant": "繁體中文",
  yue: "廣東話",
  en: "English",
  "zh-Hans": "简体中文",
  ja: "日本語",
  ko: "한국어",
};

export function isCanvasAgentLanguage(value: unknown): value is CanvasAgentLanguage {
  return typeof value === "string" && (CANVAS_AGENT_LANGUAGES as readonly string[]).includes(value);
}

// One graph edit made by the agent. The client replays these in order.
export type CanvasAgentOp =
  | { kind: "add_node"; node: CanvasNode }
  | { kind: "update_node"; nodeId: string; patch: Partial<CanvasNodeData> }
  | { kind: "remove_node"; nodeId: string }
  | { kind: "add_edge"; edge: CanvasEdge }
  | { kind: "remove_edge"; edgeId: string }
  | { kind: "move_node"; nodeId: string; position: { x: number; y: number } }
  // Previews made stale by an input change go back to idle so Run regenerates them.
  // Keeps these previews but marks them as old versions that Run regenerates.
  | { kind: "mark_stale"; nodeIds: string[] }
  | { kind: "add_group"; group: CanvasGroup }
  | {
      kind: "update_group";
      groupId: string;
      patch: Partial<Pick<CanvasGroup, "title" | "color" | "collapsed" | "memberIds">>;
    }
  | { kind: "remove_group"; groupId: string };

export type CanvasAgentGraph = { nodes: CanvasNode[]; edges: CanvasEdge[]; groups?: CanvasGroup[] };

// Store only touched entities; missing sides represent additions and removals.
export type CanvasGraphDelta = {
  nodes: { id: string; before?: CanvasNode; after?: CanvasNode }[];
  edges: { id: string; before?: CanvasEdge; after?: CanvasEdge }[];
  groups: { id: string; before?: CanvasGroup; after?: CanvasGroup }[];
  edgeOrder?: { before: string[]; after: string[] };
};
export type CanvasAgentUndo = { threadId?: string; messageId: string; delta: CanvasGraphDelta; userId?: string };

// A clickable question the agent asks when it cannot build a working graph on its own.
export type CanvasAgentQuestionOption = { id: string; label: string };
export type CanvasAgentQuestion = {
  question: string;
  options: CanvasAgentQuestionOption[];
  allowMultiple: boolean;
  // Shows a free-text box for extra details or an answer that is not in the list.
  allowOther: boolean;
};

// JSON-safe chat message sent to the canvas dock.
export type CanvasAgentMessageDto = {
  activity?: import('./canvas').CanvasAgentMessage['activity'];
  pinnedAt?: string;
  id: string;
  role: "user" | "assistant";
  text: string;
  language: string;
  proposal?: { groups: { changes: string[]; reorder: boolean }[]; executionRequested: boolean };
  planPreview?: {
    goal: import('./canvas-creative-plan').CreativePlan['goal'];
    durationSec?: number;
    aspectRatio?: string;
    scenes: Pick<import('./canvas-creative-plan').CreativePlan['scenes'][number],
      'visualDescription' | 'purpose' | 'spokenLine' | 'durationSec' | 'onScreenText' | 'transition'>[];
  };
  ops?: CanvasAgentOp[];
  conflicts?: number;
  undone?: boolean;
  question?: CanvasAgentQuestion;
  executionQuote?: CanvasAgentExecutionQuote;
  executionConfirmed?: boolean;
  imageUrls?: string[];
  documents?: { url: string; name: string }[];
  createdAt: string;
};

export const DEFAULT_CANVAS_AGENT_THREAD_ID = 'default';
export type CanvasAgentThreadDto = {
  id: string;
  title: string;
  pinned: boolean;
  updatedAt: string;
  preview: string;
};
