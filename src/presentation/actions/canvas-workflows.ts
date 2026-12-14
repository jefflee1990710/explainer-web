'use server';
import { ObjectId } from 'mongodb';
import { requireAppUser } from '@/service/auth';
import { canvasWorkflows, workflowMember } from '@/dao/canvas-workflows';
import { libraryScope } from '@/service/canvas/use-cases/workflow-library';
import { importWorkflow } from '@/service/canvas/core/scdl/workflows';

// Resolve current access on every operation, including revocation.
async function access(scope:string,canvas:string) {
  const author=(await requireAppUser()).clerkUserId;
  const key=await libraryScope(scope,canvas,author,workflowMember);
  return {author,key,collection:await canvasWorkflows()};
}
export async function listWorkflows(scope:string,canvas:string) {
  const {author,key,collection}=await access(scope,canvas);
  const docs=await collection.find({scope:key}).sort({_id:-1}).limit(30).toArray();
  return docs.map(d=>({id:d._id.toHexString(),mine:d.author===author,file:d.file}));
}
export async function publishWorkflow(scope:string,canvas:string,file:string,confirmed:boolean) {
  if (confirmed!==true) throw Error('Review the anonymous template first');
  const {author,key,collection}=await access(scope,canvas);
  const safe=importWorkflow(file);
  await collection.insertOne({author,scope:key,file:JSON.stringify(safe),createdAt:new Date()});
}
export async function withdrawWorkflow(scope:string,canvas:string,id:string) {
  const {author,key,collection}=await access(scope,canvas);
  const result=await collection.deleteOne({_id:new ObjectId(id),scope:key,author});
  if (!result.deletedCount) throw Error('Template unavailable');
}
