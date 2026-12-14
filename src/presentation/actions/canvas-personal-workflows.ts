'use server';
import { requireAppUser } from '@/service/auth';
import { personalWorkflows } from '@/dao/canvas-workflows';
import { personalKey, personalSnapshot, retainedVersions } from '@/service/canvas/core/scdl/workflows-personal';

async function access() {
  const owner=(await requireAppUser()).clerkUserId;
  if (!owner) throw Error('Sign in required');
  return {owner,collection:await personalWorkflows()};
}
export async function listPersonalWorkflows() {
  const {owner,collection}=await access();
  const items=await collection.find({owner},{projection:{name:1,version:1}}).sort({updatedAt:-1}).toArray();
  return items.map(({name,version})=>({name,version}));
}
export async function savePersonalWorkflow(name:string,xml:string) {
  const {owner,collection}=await access();
  const _id=personalKey(owner,name);
  // Keep revision numbers and the newest-first history in one atomic update.
  const result=await collection.findOneAndUpdate({_id,owner},{
    $set:{updatedAt:new Date(),name:name.trim()},$inc:{version:1},
    $push:{snapshots:{$each:[personalSnapshot(xml)],$position:0,$slice:retainedVersions}},
  },{upsert:true,returnDocument:'after',projection:{version:1}});
  if (!result) throw Error('Save failed');
  return result.version;
}
export async function loadPersonalWorkflow(name:string,version:number) {
  const {owner,collection}=await access();
  const item=await collection.findOne({_id:personalKey(owner,name),owner});
  const xml=item && Number.isSafeInteger(version) && item.snapshots[item.version-version];
  if (!xml) throw Error('Version unavailable');
  return xml;
}
export async function deletePersonalWorkflow(name:string) {
  const {owner,collection}=await access();
  await collection.deleteOne({_id:personalKey(owner,name),owner});
}
