import type {CanvasAgentGraph} from '@/model/canvas-agent';
import {findCanvasModel,type CanvasModelSpec} from '@/service/canvas/catalog/model-catalog';
import {validateEdgeConnection} from '@/service/canvas/core/graph/ports';
// Validate the whole candidate before allowing any mutation of the live document.
export function validateScdlGraph(g:CanvasAgentGraph,models:readonly CanvasModelSpec[],baseline?:CanvasAgentGraph){
 for(const list of [g.nodes,g.edges,(g.groups??[])]){const ids=new Set<string>();for(const item of list){if(ids.has(item.id))throw Error(`Duplicate ID: ${item.id}`);ids.add(item.id)}}
 const nodes=new Set(g.nodes.map(n=>n.id)),members=new Set<string>();for(const n of g.nodes){if(n.type==='model'&&n.data.modelId&&!findCanvasModel(n.data.modelId,models))throw Error(`Node ${n.id}: unknown model ${n.data.modelId}`);if(n.data.mediaUrl&&!/^https?:\/\//i.test(n.data.mediaUrl))throw Error(`Node ${n.id}: expected an HTTP(S) media reference`);}
 for(const group of (g.groups??[]))for(const id of group.memberIds){if(!nodes.has(id)||members.has(id))throw Error(`Group ${group.id}: invalid member ${id}`);members.add(id)}
 const checked:CanvasAgentGraph['edges']=[];for(const e of g.edges){const r=validateEdgeConnection(g.nodes,checked,e,models);const sameLegacyRefs = !r.valid && !!baseline && /accepts at most/.test(r.reason??'') && e.targetHandle==='refImages' && baseline.nodes.find(n=>n.id===e.target)?.data.modelId===g.nodes.find(n=>n.id===e.target)?.data.modelId && JSON.stringify(baseline.edges.filter(v=>v.target===e.target&&v.targetHandle===e.targetHandle).map(v=>[v.id,v.source,v.sourceHandle]))===JSON.stringify(g.edges.filter(v=>v.target===e.target&&v.targetHandle===e.targetHandle).map(v=>[v.id,v.source,v.sourceHandle]));if(!r.valid&&!sameLegacyRefs)throw Error(`Connection ${e.id} (${e.source}.${e.sourceHandle} → ${e.target}.${e.targetHandle}): ${r.reason}`);checked.push(e)}
}
