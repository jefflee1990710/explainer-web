import { z } from 'zod';
import type { CanvasRevisionView } from '@/model/canvas-history';
import type { ClientReview, ReviewAsset, ReviewState } from '@/model/canvas-review';

import type { CanvasProject, CanvasNode } from '@/model/canvas';

type Node = CanvasRevisionView['nodes'][number];
type LockProject = Pick<CanvasProject, 'nodes' | 'outputLocks'>;
export const lockedOutputMessage = '已鎖定核准輸出，請先由擁有者在版本審閱解鎖。';

// Protect the delivered output only. Edits that retain it may still mark it stale.
export function assertLockedOutputs(before: LockProject, nodes: CanvasNode[]) {
  if (!before.outputLocks?.length) return;
  const previous = new Map(before.nodes.map(n=>[n.id,n]));
  const next = new Map(nodes.map(n=>[n.id,n]));
  const lockedIds = new Set(before.outputLocks.map(lock=>lock.nodeId));
  if (nodes.filter(node=>lockedIds.has(node.id)).length!==lockedIds.size) throw new Error(lockedOutputMessage);
  for (const id of lockedIds) {
    const old = previous.get(id), current = next.get(id);
    if (!old || current?.type!=='model' || current.data.outputUrl!==old.data.outputUrl ||
        current.data.outputKind!==old.data.outputKind) throw new Error(lockedOutputMessage);
  }
}

export function matchesLiveOutput(live?: CanvasNode, reviewed?: Node) {
  return live?.type==='model' && live.data.status!=='queued' && live.data.status!=='running' &&
    reviewed?.id===live.id && reviewed.type==='model' && !!reviewed.data?.outputUrl?.trim() &&
    live.data.outputUrl===reviewed.data.outputUrl && live.data.outputKind===reviewed.data.outputKind;
}

export function changeOutputLock(project: LockProject, state: ReviewState, actor: Actor, input: unknown, reviewed?: Node) {
  const action = z.object({type:z.enum(['lock','unlock']),nodeId:z.string().min(1).max(256)}).strict().parse(input);
  if (actor.role!=='owner' || state.status!=='approved') throw new Error('Approval required');
  const locks = project.outputLocks ?? [];
  const existing = locks.find(lock=>lock.nodeId===action.nodeId);
  if (action.type==='lock') {
    const live = project.nodes.find(node=>node.id===action.nodeId);
    if (existing || !matchesLiveOutput(live,reviewed)) throw new Error('Output unavailable');
  } else if (existing?.version!==state.version) throw new Error('Lock changed');
  const outputLocks = action.type==='lock' ? [...locks,{nodeId:action.nodeId,version:state.version}] : locks.filter(lock=>lock!==existing);
  const review: ReviewState = {...state,revision:state.revision+1,events:[...state.events,{...action,name:actor.name,at:new Date().toISOString()}]};
  return {outputLocks,review};
}
type Actor = { role: 'owner' | 'editor'; name: string };
const schema = z.union([
  z.object({type:z.literal('comment'), text:z.string().trim().min(1).max(1500), nodeId:z.string().min(1).max(256), seconds:z.number().finite().min(0).max(86400).optional()}).strict(),
  z.object({type:z.enum(['pending','changes','approved','publish'])}).strict(),
]);

export function isVideo(node: Node) {
  return node.type === 'model' ? node.data?.outputKind === 'video' && !!node.data.outputUrl :
    node.type === 'media' && node.data?.mediaKind === 'video' && !!node.data.mediaUrl;
}

export function applyReview(state: ReviewState, actor: Actor, input: unknown, nodes: Node[]): ReviewState {
  const action = schema.parse(input);
  const invalid = new Error('Invalid review');
  if (action.type === 'comment') {
    const node = nodes.find(n => n.id === action.nodeId);
    if (!node || state.events.length >= 1000) throw invalid;
    const meta = node.data?.outputMeta;
    const url = node.type === 'model' ? node.data?.outputUrl : node.data?.mediaUrl;
    const duration = (meta && meta.url === url ? meta.durationSec : undefined) ?? node.data?.durationSeconds;
    if (action.seconds !== undefined && (!isVideo(node) || (duration !== undefined && action.seconds > duration))) throw invalid;
  } else if (action.type === 'publish') {
    if (actor.role!=='owner' || state.status!=='approved' || state.published) throw invalid;
    return {...state,published:true,revision:state.revision+1,events:[...state.events,{type:'publish',name:actor.name,at:new Date().toISOString()}]};
  } else if (action.type === 'pending') {
    if (state.status !== 'draft' && state.status !== 'changes') throw invalid;
  } else if (actor.role !== 'owner' || state.status !== 'pending') throw invalid;
  return {
    ...state, revision: state.revision + 1,
    status: action.type === 'comment' ? state.status : action.type,
    events: [...state.events, {...action, name:actor.name, at:new Date().toISOString()}],
  };
}

// Never publish uploads, arbitrary external URLs, signed links or node metadata.
export function reviewTarget(node: Node): ReviewAsset | null {
  const { outputUrl:url, outputKind:kind } = node.data ?? {};
  if (node.type !== 'model' || !url || (kind !== 'image' && kind !== 'video')) return null;
  if (!/^https:\/\/[a-z0-9-]+\.public\.blob\.vercel-storage\.com\/[^?#\\\s]+$/i.test(url)) return null;
  return {kind,url};
}

type Capability = ReviewAsset & {expires:number; version?:number; nodeId?:string; allowComments?:boolean; duration?:number; recent?:number[]};

// Explicit allowlist: neither internal events nor previous client feedback are public.
export function publicReview(record: ReviewState & { link?: Capability }, now:number): ClientReview | null {
  const link = record.link;
  if (!link || !(link.expires > now) || (link.version!==undefined && link.version!==record.version)) return null;
  return {version:record.version,status:record.status,kind:link.kind,url:link.url,
    ...(record.status==='approved' ? {published:record.published===true} : {}),
    ...(link.allowComments===true && link.nodeId && link.version===record.version ? {allowComments:true} : {})};
}

export const clientCommentSchema = z.object({
  nickname:z.string().max(40).trim().min(1).refine(value=>!/[\p{Cc}\p{Cf}]/u.test(value)),
  text:z.string().max(1500).trim().min(1),
  seconds:z.number().finite().min(0).max(86400).optional(),
}).strict();

// The link supplies the entire target. No caller-provided graph identifiers or roles.
export function clientFeedback(state:ReviewState,link:Capability,input:unknown,now:number) {
  const {nickname,text,seconds} = clientCommentSchema.parse(input);
  if (!link.nodeId || !publicReview({...state,link},now)?.allowComments || state.events.length>=1000 ||
      (seconds!==undefined && (link.kind!=='video' || (link.duration!=null && seconds>link.duration)))) throw new Error('Invalid feedback');
  const recent = (link.recent ?? []).filter(time=>time>now-60000);
  if (recent.length>=5) throw new Error('Rate limited');
  const review:ReviewState = {...state,revision:state.revision+1,events:[...state.events,{
    type:'comment',client:true,name:nickname,text,nodeId:link.nodeId,at:new Date(now).toISOString(),
    ...(seconds===undefined ? {} : {seconds}),
  }]};
  return {review,recent:[...recent,now]};
}
