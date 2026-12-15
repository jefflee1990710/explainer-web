import { ObjectId } from 'mongodb';
import { canvasVoicesCollection } from '@/dao/canvas-voices';
import { canvasProjectsCollection, charactersCollection, productsCollection } from '@/dao';
import { resourceOwner, type CanvasResourceGrant } from './resources';
export async function canvasResourceOwner(canvasId: string | undefined, runner: string, kind: CanvasResourceGrant['kind'], id: string) {
 if (!canvasId || !ObjectId.isValid(canvasId)) return runner;
 const canvas = await (await canvasProjectsCollection()).findOne({_id:new ObjectId(canvasId)});
 const owner = resourceOwner(canvas?.resourceGrants ?? [],kind,id);
 if (owner) return owner;
 throw new Error('私人資源尚未獲擁有者授權，請由擁有者重新選擇');
}
export async function ownsCanvasResource(kind: CanvasResourceGrant['kind'], id: string, clerkUserId: string): Promise<boolean> {
 if (kind === 'voice') {
  if (await (await canvasVoicesCollection()).findOne({ clerkUserId, elevenVoiceId: id })) return true;
  return Boolean(await (await charactersCollection()).findOne({clerkUserId,$or:[{'voiceSample.elevenVoiceId':id}, ...['yue','zh','en'].map(lang => ({[`voiceSamples.${lang}.elevenVoiceId`]:id}))]}));
 }
 if (!ObjectId.isValid(id)) return false;
 const col = kind === 'character' ? await charactersCollection() : await productsCollection();
 return Boolean(await col.findOne({_id:new ObjectId(id),clerkUserId}));
}
