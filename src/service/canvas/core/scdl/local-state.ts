import type {CanvasNode,CanvasNodeData} from '@/model/canvas';
import {fields,protectedParams} from './codec';
// Compare only generation inputs, recursively ignoring object insertion order.
function stable(v:unknown):unknown {return Array.isArray(v)?v.map(stable):v&&typeof v==='object'?Object.fromEntries(Object.entries(v).sort(([a],[b])=>a.localeCompare(b)).map(([k,x])=>[k,stable(x)])):v;}
export function generationInputsChanged(a:CanvasNodeData={},b:CanvasNodeData={}){return [...fields].filter(k=>!['label','fileName'].includes(k)).some(key=>{const k=key as keyof CanvasNodeData;return JSON.stringify(stable(a[k]))!==JSON.stringify(stable(b[k]))});}
export function restoreLocalState(old:CanvasNode|undefined,n:CanvasNode):CanvasNode {
 if(!old)return n;if(old.type!==n.type||old.data.modelId!==n.data.modelId)return {...n,data:{...n.data,outputClearedAt:new Date().toISOString()}};
 const owned=Object.entries(old.data.toolParams??{}).filter(([k])=>protectedParams.has(k));
 return {...n,data:{...Object.fromEntries(Object.entries(old.data).filter(([k])=>!fields.has(k))),...n.data,...(owned.length?{toolParams:{...n.data.toolParams,...Object.fromEntries(owned)}}:{})}};
}
