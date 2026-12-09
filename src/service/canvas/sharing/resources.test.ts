import assert from 'node:assert/strict';
import test from 'node:test';
import type { CanvasNode } from '@/model/canvas';
import { authorizeResourceEdits, nodeResources, resourceOwner } from './resources';
const node = (id: string): CanvasNode => ({id:'n',type:'model',position:{x:0,y:0},data:{modelId:'scro:life',toolParams:{characterId:id}}});
test('only the selecting resource owner can grant a private reference; unchanged grants survive collaboration', async () => {
 const own = async (_kind: string,id: string,uid: string) => id === 'private' && uid === 'owner';
 await assert.rejects(authorizeResourceEdits([], [node('private')], [], 'editor', own), /授權/);
 const grants = await authorizeResourceEdits([], [node('private')], [], 'owner', own);
 const kept = await authorizeResourceEdits([node('private')], [node('private')], grants, 'editor', own);
 assert.equal(resourceOwner(kept,'character','private'), 'owner');
 const untrusted = await authorizeResourceEdits([node('private')], [node('private')], [], 'owner', own);
 assert.equal(resourceOwner(untrusted, 'character', 'private'), undefined);
 await assert.rejects(authorizeResourceEdits([node('private')], [node('other')], grants, 'editor', own), /授權/);
});
test('clearing both character fields then selecting again grants only for the owner', async()=>{
 const legacy=node('private'); legacy.data.characterId='private';
 const cleared={...legacy,data:{...legacy.data,characterId:undefined,toolParams:{characterId:undefined}}};
 const owns=async(_kind:string,_id:string,user:string)=>user==='owner';
 assert.deepEqual(nodeResources(cleared),[]);
 const saved=await authorizeResourceEdits([legacy],[cleared],[],'owner',owns);
 const grants=await authorizeResourceEdits([cleared],[legacy],saved,'owner',owns);
 assert.equal(resourceOwner(grants,'character','private'),'owner');
 await assert.rejects(authorizeResourceEdits([cleared],[legacy],saved,'editor',owns),/授權/);
 const halfCleared={...legacy,data:{...legacy.data,toolParams:{characterId:undefined}}};
 assert.equal(nodeResources(halfCleared).length,1);
 assert.deepEqual(await authorizeResourceEdits([legacy],[halfCleared],[],'owner',owns),[]);
});
test('public voice presets need no grant but a raw voice requires its owner', async () => {
 const voice = (id: string): CanvasNode => ({...node(''), data: {modelId:'scro:tts', toolParams:{ttsVoiceId:id}}});
 assert.deepEqual(nodeResources(voice('alan')), []);
 const raw = voice('privateVoice123');
 await assert.rejects(authorizeResourceEdits([], [raw], [], 'editor', async () => false), /授權/);
 const grants = await authorizeResourceEdits([], [raw], [], 'owner', async (kind,id,user) => kind === 'voice' && id === 'privateVoice123' && user === 'owner');
 assert.equal(resourceOwner(grants, 'voice', 'privateVoice123'), 'owner');
});
