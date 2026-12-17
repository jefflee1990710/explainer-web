// One chat turn of the Scro canvas agent (Hermes-style loop): the model calls tools
// until it answers, asks the user a question, or hits the step budget. New nodes that
// cannot run yet get one repair pass plus deterministic wiring, and a no-tool summary
// call makes sure the reply matches the final canvas.

import type { ToolSet } from "ai";
import { nameAddedNodes } from './node-label';
import { directGenerate } from './direct-api';
import { buildMediaReviewTools } from './media-review';
import { buildAudioReviewTools } from './audio-review';
import { buildChangeReviewTools, type ChangeReviewContext } from './change-review';
import { buildResearchTools } from './research-tools';
import { buildWebTools } from './web-tools';
import { creativeContext } from './creative-tools';
import { checkWorkflow } from './workflow-tools';
import type { CanvasAgentMessage, CanvasEdge, CanvasGroup, CanvasNode } from "@/model/canvas";
import { normalizeCanvasGroups } from "@/service/canvas/core/groups";
import type { CanvasModelSpec } from "@/service/canvas/catalog/model-catalog";
import type {
  CanvasLibraryAsset,
  CanvasLibraryCharacterOption,
} from "@/model/canvas-dto";
import {
  autofixCanvasAgentGaps,
  describeCanvasAgentGaps,
  findCanvasAgentGaps,
} from "@/service/canvas-agent/gaps";
import {
  buildCanvasAgentRepairPrompt,
  buildCanvasAgentSummaryPrompt,
  buildCanvasAgentSystemPrompt,
} from "@/service/canvas-agent/prompt";
import {
  buildCanvasAgentModelMessages,
  chatImageAssets,
  type CanvasAgentModelMessage,
} from "@/service/canvas-agent/chat-images";
import { addCanvasAgentDocumentMessages, type CanvasAgentDocument } from "./chat-documents";
import { buildCanvasAgentTools } from "@/service/canvas-agent/tools";
import { createWorkingGraph } from "@/service/canvas-agent/working-graph";
import type {
  CanvasAgentLanguage,
  CanvasAgentOp,
  CanvasAgentQuestion,
} from "@/model/canvas-agent";

export const CANVAS_AGENT_MAX_STEPS = 12;
export const CANVAS_AGENT_REPAIR_STEPS = 6;
export const CANVAS_AGENT_HISTORY_LIMIT = 20;

export type CanvasAgentHistoryMessage = {
  role: "user" | "assistant";
  text: string;
  imageUrls?: readonly string[];
  documents?: readonly CanvasAgentDocument[];
};

export type CanvasAgentGenerate = (input: {
  system: string;
  messages: CanvasAgentModelMessage[];
  tools?: ToolSet;
  maxSteps: number;
  onText?: (text: string) => void;
  onProgress?: (label: string) => void;
  signal?: AbortSignal;
}) => Promise<{ text: string; endedOnToolCalls: boolean }>;

const defaultGenerate: CanvasAgentGenerate = directGenerate;

type CreativeContext = Pick<CanvasAgentMessage, 'memory' | 'plan'>;
export async function runCanvasAgentTurn(input: CreativeContext & {
  planFirst?: boolean;
  askOnly?: boolean;
  language: CanvasAgentLanguage;
  message: string;
  changeReview?: ChangeReviewContext;
  history: readonly CanvasAgentHistoryMessage[];
  nodes: CanvasNode[];
  edges: CanvasEdge[];
  groups?: CanvasGroup[];
  catalog: readonly CanvasModelSpec[];
  assets: readonly CanvasLibraryAsset[];
  characters?: readonly CanvasLibraryCharacterOption[];
  imageUrls?: readonly string[];
  documents?: readonly CanvasAgentDocument[];
  documentUserId?: string;
  documentFetch?: typeof fetch;
  generate?: CanvasAgentGenerate;
  onText?: (text: string) => void;
  onProgress?: (label: string) => void;
  signal?: AbortSignal;
}): Promise<CreativeContext & {
  reply: string;
  ops: CanvasAgentOp[];
  nodes: CanvasNode[];
  edges: CanvasEdge[];
  groups: CanvasGroup[];
  question?: CanvasAgentQuestion;
  executionRequest?: import('@/model/canvas-agent').CanvasAgentExecutionRequest;
  fitViewNodeIds?: string[];
}> {
  const generate: CanvasAgentGenerate = async options => {
    input.signal?.throwIfAborted();
    const result = await (input.generate ?? defaultGenerate)({
      ...options, signal: input.signal, onProgress: input.onProgress,
    });
    input.signal?.throwIfAborted();
    return result;
  };
  const built = buildCanvasAgentModelMessages({
    history: input.history,
    message: input.message,
    imageUrls: input.imageUrls,
    historyLimit: CANVAS_AGENT_HISTORY_LIMIT,
  });
  const graph = createWorkingGraph({
    ...input,
    assets: [...chatImageAssets(built.imageUrls), ...input.assets],
  });
  graph.memory = input.memory;
  graph.plan = input.plan;
  const system = buildCanvasAgentSystemPrompt({ language: input.language, graph }) + creativeContext(graph) +
    (input.askOnly ? '\nAsk mode overrides editing instructions. Answer read-only questions and suggest changes in prose. Never edit, request execution, or claim to have changed the canvas.' : input.planFirst ? '\nPlan-first mode: use the same editing tools on the draft. Describe changes as proposals awaiting approval, never as saved or executed.' : '\nAgent mode: edit the canvas directly when requirements are clear. Never ask for Apply or approval of graph edits. Paid execution still requires separate human confirmation.');
  // Match image history trimming so document parts attach to the same user message.
  const recent = input.history.slice(-CANVAS_AGENT_HISTORY_LIMIT);
  while (recent[0]?.role === "assistant") recent.shift();
  const messages = await addCanvasAgentDocumentMessages({
    messages: built.messages,
    history: recent,
    documents: input.documents,
    userId: input.documentUserId ?? "",
    fetch: input.documentFetch,
  });

  // Explicit allowlist keeps future mutation tools out of Ask mode.
  const tools = buildCanvasAgentTools(graph);
  const { get_canvas, get_node_detail, get_execution_status, list_models, list_assets,
    inspect_output, read_scdl, read_transcript, validate_workflow, estimate_workflow_cost } = tools;
  const first = await generate({
    system,
    messages,
    tools: {
      ...(input.askOnly ? { get_canvas, get_node_detail, get_execution_status, list_models,
        list_assets, inspect_output, read_scdl, read_transcript, validate_workflow, estimate_workflow_cost } : tools),
      ...buildWebTools(input.message),
      ...buildMediaReviewTools(graph),
      ...buildAudioReviewTools(graph),
      ...buildChangeReviewTools(graph, input),
      ...buildResearchTools(),
    },
    maxSteps: CANVAS_AGENT_MAX_STEPS,
    onText: input.onText,
  });

  // Ask never enters the editing repair loop or persists creative state.
  if (input.askOnly) {
    const reply = first.text || (await generate({ system, messages, maxSteps: 1, onText: input.onText })).text;
    return { reply, nodes: input.nodes, edges: input.edges, groups: input.groups ?? [], ops: [] };
  }
  let reply = first.text;
  let hitStepLimit = first.endedOnToolCalls;
  let needsSummary = first.endedOnToolCalls || !reply;

  // The graph must run as-is: one repair pass for new nodes with empty inputs,
  // then wire whatever has a single obvious answer.
  let gaps = graph.question || graph.executionRequest ? [] : findCanvasAgentGaps(graph);
  const workflowIssues = graph.question || graph.executionRequest ? [] : checkWorkflow(graph);
  if (gaps.length > 0 || workflowIssues.length) {
    const repair = await generate({
      system: buildCanvasAgentRepairPrompt({
        language: input.language,
        graph,
        gapLines: [describeCanvasAgentGaps(graph, gaps), ...workflowIssues].filter(Boolean).join('\n'),
      }) + creativeContext(graph),
      messages,
      tools: buildCanvasAgentTools(graph),
      maxSteps: CANVAS_AGENT_REPAIR_STEPS,
      onText: input.onText,
    });
    hitStepLimit ||= repair.endedOnToolCalls;
    if (graph.question) {
      reply = repair.text;
      needsSummary = false;
      gaps = [];
    } else {
      gaps = findCanvasAgentGaps(graph);
      if (autofixCanvasAgentGaps(graph, gaps) > 0) gaps = findCanvasAgentGaps(graph);
      // The first reply described a graph that has since changed.
      needsSummary = true;
    }
  }

  if (graph.question) {
    // A late question (including repair) invalidates every provisional edit and quote.
    return { reply: graph.question.question, question: graph.question, ops: [],
      nodes: input.nodes, edges: input.edges, groups: input.groups ?? [] };
  }
  nameAddedNodes(graph);
  if (needsSummary) {
    const summary = await generate({
      system: buildCanvasAgentSummaryPrompt({
        language: input.language,
        graph,
        gapLines: [describeCanvasAgentGaps(graph, gaps), ...checkWorkflow(graph)].filter(Boolean).join('\n') || undefined,
        hitStepLimit,
      }),
      messages,
      maxSteps: 1,
      onText: input.onText,
    });
    reply = summary.text;
  }

  // A tool request never means execution. Unresolved inputs take priority over optimistic prose.
  if (graph.executionRequest) {
    reply = { en:'Nothing has run. Review the quote and any blockers before confirming.', 'zh-Hant':'尚未執行。請先檢查報價和待解決的問題，再確認生成。', 'zh-Hans':'尚未执行。请先检查报价和待解决的问题，再确认生成。', yue:'未開始生成。請先睇報價同要處理嘅問題，再確認。', ja:'未実行です。見積もりと問題点を確認してください。', ko:'아직 실행되지 않았습니다. 견적과 문제를 먼저 확인하세요.' }[input.language];
  } else {
    const issues = checkWorkflow(graph);
    if (issues.length || gaps.length) {
      const warning = {en:'Draft only. Resolve these issues before running', 'zh-Hant':'草稿尚未完成，執行前請先處理以下問題', 'zh-Hans':'草稿尚未完成，执行前请先处理以下问题', yue:'草稿未完成，請先處理以下問題', ja:'下書きです。実行前に次の問題を解決してください', ko:'초안입니다. 실행 전에 다음 문제를 해결하세요'}[input.language];
      const details = [...new Set([...gaps.map(gap => `${gap.modelName} — ${gap.port}`), ...issues])];
      reply = `${warning}\n${details.slice(0,8).map(line => `- ${line}`).join('\n')}`;
    }
  }

  // Keep the user-visible continuation cue even when the reply was corrected.
  if (graph.remainingWork?.length) {
    const cue = { en: 'Remaining (reply “continue”):', 'zh-Hant': '剩餘工作（回覆「繼續」）：', 'zh-Hans': '剩余工作（回复「继续」）：', yue: '仲有以下工作（覆「繼續」）：', ja: '残りの作業（「続けて」と返信）：', ko: '남은 작업 (“계속”이라고 답하세요):' }[input.language];
    reply = `${reply}\n\n${cue}\n${graph.remainingWork.map(item => `- ${item}`).join('\n')}`.trim();
  }
  return {
    reply,
    ...(graph.memoryChanged ? {memory: graph.memory} : {}),
    ...(graph.planChanged ? {plan: graph.plan} : {}),
    ops: graph.ops,
    nodes: graph.nodes,
    edges: graph.edges,
    groups: normalizeCanvasGroups(graph.groups, graph.nodes),
    ...(graph.executionRequest ? { executionRequest: graph.executionRequest } : {}),
    ...(graph.fitViewNodeIds ? { fitViewNodeIds: graph.fitViewNodeIds } : {}),
  };
}
