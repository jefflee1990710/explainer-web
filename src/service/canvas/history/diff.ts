import type { CanvasHistoryChange, HistoryValue } from '@/model/canvas-history';
import { findCanvasModel } from '@/service/canvas/catalog/model-catalog';
import { SETTINGS_VAR_KEY } from '@/model/canvas-settings';

type RecordValue = Record<string, unknown>;
const record = (value: unknown): RecordValue => value && typeof value === 'object' && !Array.isArray(value) ? value as RecordValue : {};
const groupParamKeys = ['characterId', 'language', 'skillSlug', 'durationPreset', 'aspectRatio', 'framing'];
const dataKeys = ['label','mediaKind','mediaUrl','fileName','characterId','text','modelId','presetId','prompt','negativePrompt','aspectRatio','resolution','durationSeconds','videoPromptMode','seed','outputUrl','outputKind'];
// Only editable data is projected; server receipts and unknown metadata never enter history.
const privateKey = /secret|token|password|credential|api.?key|authorization|grant|cookie|session|planStatus|planError|planningWith|plannerVideoId|progress|messages|chatHistory|conversation/i;
function clean(value: unknown): HistoryValue | undefined {
 if (typeof value === 'string' && /^https?:\/\//i.test(value)) {
  try { const url=new URL(value); url.username='';url.password='';url.search='';url.hash='';return url.toString(); } catch { return '[invalid URL]'; }
 }
 if (value === null || typeof value === 'string' || typeof value === 'boolean') return value;
 if (typeof value === 'number') return Number.isFinite(value) ? value : undefined;
 // Free-form objects are never traversed: each container has its own projection.
 return undefined;
}
function pick(value: unknown, keys: string[]): Record<string, HistoryValue> {
 const obj=record(value);
 return Object.fromEntries(keys.flatMap(k => { const v=clean(obj[k]); return v === undefined ? [] : [[k,v]]; }));
}
export function historySnapshot(value: unknown): Record<string, HistoryValue> {
 const project=record(value);
 const nodes=(Array.isArray(project.nodes)?project.nodes:[]).map(n => {
  const node=record(n), data=record(node.data), selected=pick(data,dataKeys);
  const specs=typeof data.modelId==='string' ? findCanvasModel(data.modelId)?.toolParams ?? [] : [];
  const params=pick(data.toolParams,specs.filter(s=>!privateKey.test(s.key)).map(s=>s.key));
  // This flag selects the planner card; payloads and runtime state stay excluded.
  const plannerMode = record(data.toolParams).plannerMode;
  if (data.modelId === 'scro:talking-head' && typeof plannerMode === 'boolean') params.plannerMode = plannerMode;
  if(Object.keys(params).length) selected.toolParams=params;
  if(data.settings) {
   const vars=record(record(data.settings).vars);
   selected.settings={vars:pick(vars,Object.keys(vars).filter(k=>SETTINGS_VAR_KEY.test(k) && !privateKey.test(k) && typeof vars[k]==='string').sort())};
  }
  return { ...pick(node,['id','type']), position:pick(node.position,['x','y']), data:selected } as Record<string, HistoryValue>;
 });
 const edges=(Array.isArray(project.edges)?project.edges:[]).map(e=>pick(e,['id','source','sourceHandle','target','targetHandle']));
 const groups=(Array.isArray(project.groups)?project.groups:[]).map(g=>{
  // Canvas groups store memberIds. History keeps that membership as nodeIds.
  const raw=record(g);
  const ids=Array.isArray(raw.memberIds)?raw.memberIds:Array.isArray(raw.nodeIds)?raw.nodeIds:[];
  const params = pick(raw.params, groupParamKeys.filter(key => typeof record(raw.params)[key] === 'string' && (record(raw.params)[key] as string).length <= 200));
  return {...pick(g,['id','title','color','kind','collapsed']), ...(Object.keys(params).length ? { params } : {}), nodeIds:ids.filter((id): id is string=>typeof id==='string')};
 });
 return { title:clean(project.title) ?? '', nodes:Object.fromEntries(nodes.map(n=>[String(n.id),n])), edges:Object.fromEntries(edges.map(e=>[String(e.id),e])), edgeOrder:edges.map(e=>e.id), groups:Object.fromEntries(groups.map(g=>[String(record(g).id),g])) };
}
export function historyDiff(before: unknown, after: unknown): CanvasHistoryChange[] {
 const changes: CanvasHistoryChange[]=[];
 function visit(a: HistoryValue | undefined,b: HistoryValue | undefined,path:string) {
  if(JSON.stringify(a)===JSON.stringify(b)) return;
  if(a!==undefined && b!==undefined && a!==null && b!==null && typeof a==='object' && typeof b==='object' && !Array.isArray(a) && !Array.isArray(b)) {
   for(const key of new Set([...Object.keys(a),...Object.keys(b)])) visit(a[key],b[key],path?`${path}.${key}`:key);
  } else changes.push({path,kind:a===undefined?'added':b===undefined?'removed':'changed',...(a===undefined?{}:{before:a}),...(b===undefined?{}:{after:b})});
 }
 visit(historySnapshot(before),historySnapshot(after),'');
 return changes;
}
