import { ObjectId } from 'mongodb';
import { getDb } from './mongo';
import { canvasProjectsCollection } from '@/dao';
import { canvasMemberFilter } from '@/service/canvas/sharing/access';

type RecordDoc = {scope:string; author:string; file:string; createdAt:Date};
export async function canvasWorkflows() {
  return (await getDb()).collection<RecordDoc>('canvas_workflows');
}

type PersonalWorkflow = {_id:string; owner:string; name:string; version:number; snapshots:string[]; updatedAt:Date};
// Private SCDL never enters the anonymous library collection.
export async function personalWorkflows() {
  return (await getDb()).collection<PersonalWorkflow>('canvas_personal_workflows');
}

// Read only membership, never fetch the underlying canvas content.
export async function workflowMember(canvas:string,user:string) {
  return !!await (await canvasProjectsCollection()).findOne(
    {_id:new ObjectId(canvas),...canvasMemberFilter(user)}, {projection:{_id:1}},
  );
}
