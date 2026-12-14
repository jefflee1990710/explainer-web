import type { CanvasAgentGraph as Graph } from '@/model/canvas-agent';
import type { CanvasModelSpec } from '@/model/canvas-model';
import { estimateCanvasModelCostUsd } from '@/service/canvas/catalog/pricing';
import { parseWorkflowCsv } from './workflow-csv';
import { variableTypes } from './workflows';

// Form fields use the same quoting and validation path as uploaded rows.
export function workflowCsv(names:string[], rows:ReadonlyMap<string,string>[]) {
  if (!names.length) return '';
  return [names.join(','), ...rows.map(row=>names.map(name=>`"${(row.get(name)??'').replaceAll('"','""')}"`).join(','))].join('\n');
}

export function previewWorkflow(template:Graph, csv:string, models:readonly CanvasModelSpec[]) {
  const names=[...variableTypes(template).keys()];
  const rows=parseWorkflowCsv(csv,names);
  const specs=new Map(models.map(m=>[m.id,m]));
  let usd=0, unknown=0;
  for (const node of template.nodes) {
    if (node.type!=='model') continue;
    const spec=specs.get(node.data.modelId??'');
    if (!spec || spec.category==='text') { unknown++; continue; }
    try {
      const referenceImages=template.edges.filter(e=>e.target===node.id && e.targetHandle==='refImages').length;
      const price=estimateCanvasModelCostUsd(spec,{...node.data,referenceImages});
      if (Number.isFinite(price) && (price>0 || (price===0 && spec.provider==='ffmpeg'))) usd+=price;
      else unknown++;
    } catch { unknown++; }
  }
  const totals=(copies:number)=>({copies,nodes:template.nodes.length*copies,usd:usd*copies,unknown:unknown*copies});
  return {batch:totals(rows.length),sample:totals(1),first:workflowCsv(names,rows.slice(0,1)),remaining:rows.length>1?workflowCsv(names,rows.slice(1)):''};
}
