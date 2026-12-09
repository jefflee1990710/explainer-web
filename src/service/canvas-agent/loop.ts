// One chat turn of the Scro canvas agent (Hermes-style loop): the model calls tools
// until it answers, asks the user a question, or hits the step budget. New nodes that
// cannot run yet get one repair pass plus deterministic wiring, and a no-tool summary
// call makes sure the reply matches the final canvas.

import { generateText, hasToolCall, stepCountIs, type ModelMessage, type ToolSet } from "ai";
import type { CanvasEdge, CanvasGroup, CanvasNode } from "@/model/canvas";
import { canvasAgentModel } from "@/service/canvas-agent/model";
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
}) => Promise<{ text: string; endedOnToolCalls: boolean }>;

const defaultGenerate: CanvasAgentGenerate = async ({ system, messages, tools, maxSteps }) => {
  const result = await generateText({
    model: canvasAgentModel(),
    system,
    messages: messages as ModelMessage[],
    // ask_user hands the turn back to the user, so the loop stops right after it.
    ...(tools ? { tools, stopWhen: [stepCountIs(maxSteps), hasToolCall("ask_user"), hasToolCall("request_execution")] } : {}),
  });
  return { text: result.text.trim(), endedOnToolCalls: result.finishReason === "tool-calls" };
};

export async function runCanvasAgentTurn(input: {
  language: CanvasAgentLanguage;
  message: string;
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
}): Promise<{
  reply: string;
  ops: CanvasAgentOp[];
  nodes: CanvasNode[];
  edges: CanvasEdge[];
  groups: CanvasGroup[];
  question?: CanvasAgentQuestion;
  executionRequest?: import('@/model/canvas-agent').CanvasAgentExecutionRequest;
  fitViewNodeIds?: string[];
}> {
  const generate = input.generate ?? defaultGenerate;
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
  const system = buildCanvasAgentSystemPrompt({ language: input.language, graph });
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

  const first = await generate({
    system,
    messages,
    tools: buildCanvasAgentTools(graph),
    maxSteps: CANVAS_AGENT_MAX_STEPS,
  });

  let reply = first.text;
  let hitStepLimit = first.endedOnToolCalls;
  let needsSummary = first.endedOnToolCalls || !reply;

  // The graph must run as-is: one repair pass for new nodes with empty inputs,
  // then wire whatever has a single obvious answer.
  let gaps = graph.question || graph.executionRequest ? [] : findCanvasAgentGaps(graph);
  if (gaps.length > 0) {
    const repair = await generate({
      system: buildCanvasAgentRepairPrompt({
        language: input.language,
        graph,
        gapLines: describeCanvasAgentGaps(graph, gaps),
      }),
      messages,
      tools: buildCanvasAgentTools(graph),
      maxSteps: CANVAS_AGENT_REPAIR_STEPS,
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
    // The dock shows the question itself, so the reply may be a single line.
    reply = reply || graph.question.question;
  } else if (needsSummary) {
    const summary = await generate({
      system: buildCanvasAgentSummaryPrompt({
        language: input.language,
        graph,
        gapLines: gaps.length > 0 ? describeCanvasAgentGaps(graph, gaps) : undefined,
        hitStepLimit,
      }),
      messages,
      maxSteps: 1,
    });
    reply = summary.text;
  }

  // The persisted assistant message is the checkpoint; no extra model call or hidden state on resume.
  if (graph.remainingWork?.length) {
    const cue = { en: 'Remaining (reply “continue”):', 'zh-Hant': '剩餘工作（回覆「繼續」）：', 'zh-Hans': '剩余工作（回复「继续」）：', yue: '仲有以下工作（覆「繼續」）：', ja: '残りの作業（「続けて」と返信）：', ko: '남은 작업 (“계속”이라고 답하세요):' }[input.language];
    reply = `${reply}\n\n${cue}\n${graph.remainingWork.map(item => `- ${item}`).join('\n')}`.trim();
  }
  return {
    reply,
    ops: graph.ops,
    nodes: graph.nodes,
    edges: graph.edges,
    groups: normalizeCanvasGroups(graph.groups, graph.nodes),
    ...(graph.question ? { question: graph.question } : {}),
    ...(graph.executionRequest ? { executionRequest: graph.executionRequest } : {}),
    ...(graph.fitViewNodeIds ? { fitViewNodeIds: graph.fitViewNodeIds } : {}),
  };
}
