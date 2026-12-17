import { messageThreadFilter, normalizedThreadId, threadUndoId } from './thread-scope';
import { ObjectId } from 'mongodb';
import { canvasAgentMessagesCollection, canvasProjectsCollection } from '@/dao';
import { getClientPromise } from '@/dao/mongo';
import { canvasGroupsForProject } from '@/service/canvas/core/groups';
import { canvasMemberFilter } from '@/service/canvas/sharing/access';
import { verificationFailures } from './change-review';
import { commitGraphEdit } from '@/service/canvas/use-cases/graph-edit';
import { IncompleteCanvasEdit, matchesCommittedEdit } from './commit-check';
import { quoteCanvasAgentExecution } from './execution-confirmation';
import { serializeCanvasAgentMessage } from './history';
import { proposalOps, selectProposal, type ProposalMessage } from './proposal';
import { reconcileGraph } from './reconcile';
import { assertNoNewDirectors } from './director-policy';

export const proposalDeps = {client:getClientPromise, messages:canvasAgentMessagesCollection, projects:canvasProjectsCollection, commit:commitGraphEdit, quote:quoteCanvasAgentExecution};

// Consume the server-owned proposal once, atomically with its graph and undo receipt.
export async function resolveProposal(userId:string, canvasId:string, decision:{messageId:string;selected:number[]|null}, deps=proposalDeps, control?: import('./turn-control').TurnControl, threadId?: string) {
  const {messageId,selected} = decision;
  const failure = {ok:false as const,error:'Proposal unavailable or canvas changed. Request a fresh plan.'};
  if (!ObjectId.isValid(canvasId) || !ObjectId.isValid(messageId)) return failure;
  const identity = {canvasId:new ObjectId(canvasId), clerkUserId:userId,...messageThreadFilter(threadId)};
  const filter = {...identity,_id:new ObjectId(messageId),role:'assistant' as const,proposal:{$exists:true}};
  const [client,messages,projects] = await Promise.all([deps.client(),deps.messages(),deps.projects()]);
  const result = await client.withSession(session=>session.withTransaction(async()=>{
    const project = await projects.findOne({_id:identity.canvasId,...canvasMemberFilter(userId)},{session});
    if (!project) return null;
    const reply:ProposalMessage|null = await messages.findOne(filter,{session});
    if (!reply?.proposal) return null;
    const {proposal} = reply;
    const user = await messages.findOne({...identity,_id:proposal.userMessageId,role:'user'},{session});
    if (!user) return null;
    await control?.commit(session);
    const zh = reply.language.startsWith('zh') || reply.language==='yue';
    let current = project;
    let full = false;
    delete reply.proposal;
    if (selected === null) {
      reply.text = zh ? '已拒絕提案。畫布未變更。' : 'Proposal rejected. No edits applied.';
      delete reply.question;
    } else {
      const base = {nodes:project.nodes,edges:project.edges,groups:canvasGroupsForProject(project.nodes,project.groups)};
      const choice = selectProposal(base,proposal,selected);
      const {graph,conflicts} = reconcileGraph(base,choice.delta);
      if (conflicts) throw new IncompleteCanvasEdit();
      assertNoNewDirectors(base.nodes,graph.nodes);
      const committed = await deps.commit(userId,canvasId,{delta:choice.delta,turnId:messageId,threadId:normalizedThreadId(threadId)},session);
      if (!committed?.applied || committed.conflicts || !matchesCommittedEdit(committed.project,choice.delta)) throw new IncompleteCanvasEdit();
      current = committed.project;
      full = choice.full;
      // Partial approval only promises the selected delta, not the entire draft.
      if (full && verificationFailures(current, proposal.checks ?? []).length) throw new IncompleteCanvasEdit();
      reply.ops = proposalOps(choice.delta);
      if (full && proposal.memory) reply.memory = proposal.memory;
      if (full && proposal.plan !== undefined) reply.plan = proposal.plan;
      reply.text = zh ? `已套用 ${selected.length}/${proposal.groups.length} 組修改，未執行生成。` : `Applied ${selected.length}/${proposal.groups.length} groups. Nothing has run.`;
    }
    const saved = await messages.replaceOne(filter,reply,{session});
    if (!saved.matchedCount) throw new IncompleteCanvasEdit();
    return {current,user,reply,request:full ? proposal.executionRequest : undefined};
  })).catch(error=>{
    if (error instanceof IncompleteCanvasEdit) return null;
    throw error;
  });
  if (!result) return failure;
  const {current,user,reply,request} = result;
  // A failed preflight cannot turn a successful edit into a retryable mutation.
  if (request) {
    try {
      const quote = await deps.quote(userId,canvasId,request);
      const saved = await messages.updateOne({...identity,_id:reply._id},{$set:{executionQuote:quote}});
      if (saved.matchedCount) reply.executionQuote = quote;
    } catch { reply.text += ' Quote unavailable. Request a new quote.'; }
  }
  return {ok:true as const,user:serializeCanvasAgentMessage(user),reply:serializeCanvasAgentMessage(reply),
    graph:{nodes:current.nodes,edges:current.edges,groups:canvasGroupsForProject(current.nodes,current.groups)},
    conflicts:0,undoId:threadUndoId(current,userId,threadId),ops:reply.ops ?? [],fitViewNodeIds:undefined,
    // Approval must never initiate an automatic planner on the client.
    appliedNodeIds:[] as string[]};
}
