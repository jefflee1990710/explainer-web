import type { CanvasNode } from '@/model/canvas';

export type CanvasResourceGrant = { kind: 'character' | 'product' | 'voice'; id: string; ownerUserId: string };
export function resourceOwner(grants: CanvasResourceGrant[], kind: CanvasResourceGrant['kind'], id: string) {
 return grants.find(g => g.kind === kind && g.id === id)?.ownerUserId;
}
export function nodeResources(node: CanvasNode): Array<Pick<CanvasResourceGrant,'kind'|'id'>> {
 const p = node.data.toolParams ?? {};
 const refs: Array<Pick<CanvasResourceGrant,'kind'|'id'>> = [];
 for (const [kind, value] of [['character',node.data.characterId],['character',p.characterId],['product',p.productId], ...((Array.isArray(p.characterIds) ? p.characterIds : []).map(id => ['character',id]))] as const) {
  if (typeof value === 'string' && value) refs.push({kind: kind as CanvasResourceGrant['kind'],id:value});
 }
 const voice = p.ttsVoiceId ?? p.voicePreset;
 if (typeof voice === 'string' && voice.length >= 10) refs.push({kind:'voice',id:voice});
 return refs;
}
export async function authorizeResourceEdits(before: CanvasNode[], after: CanvasNode[], grants: CanvasResourceGrant[], actor: string, owns: (kind: CanvasResourceGrant['kind'], id: string, actor: string) => Promise<boolean>): Promise<CanvasResourceGrant[]> {
 const next = [...grants];
 for (const node of after) {
  const old = before.find(n => n.id === node.id);
  for (const ref of nodeResources(node)) {
   if (resourceOwner(next,ref.kind,ref.id)) continue;
   // Existing untrusted references require an explicit reselection, never a Run autosave.
   if (old && nodeResources(old).some(r => r.kind === ref.kind && r.id === ref.id)) continue;
   if (!await owns(ref.kind,ref.id,actor)) throw new Error('私人資源尚未獲擁有者授權');
   next.push({...ref,ownerUserId:actor});
  }
 }
 return next;
}
