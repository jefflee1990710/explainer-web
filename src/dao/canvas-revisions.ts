import { BSON, ObjectId, type ClientSession, type Collection, type Filter, type UpdateFilter } from 'mongodb';
import { getClientPromise, getDb } from '@/dao/mongo';
import type { CanvasProject } from '@/model/canvas';
import type { CanvasHistorySource, CanvasRevisionDetail } from '@/model/canvas-history';
import { assertLockedOutputs } from '@/service/canvas/review';
import { historyDiff } from '@/service/canvas/history/diff';

export type RevisionRecord = Omit<CanvasRevisionDetail, 'createdAt'> & { _id: string; canvasId: ObjectId; createdAt: Date; projectionVersion?: number };
type VersionedProject = CanvasProject & { historyVersion?: number };
let indexed: Promise<unknown> | undefined;
export async function canvasRevisionsCollection() {
 const collection=(await getDb()).collection<RevisionRecord>('canvas_revisions');
 indexed ??= collection.createIndex({canvasId:1,version:-1},{unique:true}).catch(error=>{indexed=undefined;throw error;});
 await indexed;
 return collection;
}
export async function withCanvasHistoryTransaction<T>(work: (session: ClientSession) => Promise<T>, session?: ClientSession): Promise<T> {
 if(session) {
  if(!session.inTransaction()) throw new Error('Canvas history requires a transaction');
  return work(session);
 }
 return (await getClientPromise()).withSession(s=>s.withTransaction(()=>work(s), { readConcern:{level:'snapshot'},writeConcern:{w:'majority'} }));
}
// The deterministic _id enforces unique (canvas, version), including transaction retries.
export async function recordCanvasRevision(before: CanvasProject, after: CanvasProject, actor: string, source: CanvasHistorySource, session: ClientSession, deps?: { projects: Collection<VersionedProject>; revisions: Collection<RevisionRecord> }) {
 if(!session.inTransaction()) throw new Error('Canvas history requires a transaction');
 // A rejected write rolls back its transaction before any history is appended.
 assertLockedOutputs(before,after.nodes);
 const changes=historyDiff(before,after);
 if(!changes.length) return;
 const db=deps ? null : await getDb();
 const projects=deps?.projects ?? db!.collection<VersionedProject>('canvas_projects');
 const revisions=deps?.revisions ?? await canvasRevisionsCollection();
 const previous=(before as VersionedProject).historyVersion ?? 0;
 const version=(previous || 1)+1;
 const stamp=after.updatedAt;
 if(!previous) await revisions.insertOne({ _id:`${before._id}:1`,canvasId:before._id,version:1,createdAt:before.updatedAt,actor:'',source:'baseline',counts:{added:0,changed:0,removed:0},changes:[] },{session});
 const revision: RevisionRecord = { projectionVersion: 2, _id:`${before._id}:${version}`,canvasId:before._id,version,createdAt:stamp,actor,source,counts:{added:changes.filter(c=>c.kind==='added').length,changed:changes.filter(c=>c.kind==='changed').length,removed:changes.filter(c=>c.kind==='removed').length},changes };
 // Leave BSON headroom; an oversized diff must not abort an otherwise valid canvas save.
 if(BSON.calculateObjectSize(revision)>8*1024*1024) {
  revision.changes=[];
  revision.detailsTruncated=true;
 }
 await revisions.insertOne(revision,{session});
 const result=await projects.updateOne({_id:before._id,historyVersion:previous || {$exists:false}},{$set:{historyVersion:version}},{session});
 if(result.matchedCount!==1) throw new Error('Canvas history version conflict');
 return version;
}

// Read before/after with the same predicate/session as the successful write.
export async function updateCanvasWithHistory(filter: Filter<CanvasProject>, update: UpdateFilter<CanvasProject>, actor: string, source: CanvasHistorySource, session?: ClientSession): Promise<CanvasProject | null> {
 return withCanvasHistoryTransaction(async s=>{
  const projects=(await getDb()).collection<CanvasProject>('canvas_projects');
  const before=await projects.findOne(filter,{session:s});
  if(!before) return null;
  const after=await projects.findOneAndUpdate(filter,update,{session:s,returnDocument:'after'});
  if(after) await recordCanvasRevision(before,after,actor,source,s);
  return after;
 },session);
}
