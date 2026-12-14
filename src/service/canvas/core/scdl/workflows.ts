import type { CanvasAgentGraph as Graph } from '@/model/canvas-agent';
import { canvasNodeSchema, canvasEdgeSchema, canvasGroupSchema } from '@/model/canvas';
import { STATIC_CANVAS_MODELS, type CanvasModelSpec } from '@/service/canvas/catalog/model-catalog';
import { z } from 'zod';
import { decodeScdl, encodeScdl } from './codec';
import { validateScdlGraph } from './validate';
import { parseWorkflowCsv } from './workflow-csv';

// Capture only authorable fields and keep internal edges in input order.
export function captureWorkflow(graph: Graph, groupId?: string): Graph {
  const groups = (graph.groups ?? []).filter(g => !groupId || g.id === groupId);
  const members = new Set(groups.flatMap(g => g.memberIds));
  const nodes = graph.nodes.filter(n => !groupId || members.has(n.id));
  if (!nodes.length) throw Error('Select a non-empty workflow');
  const ids = new Set(nodes.map(n => n.id));
  const edges = graph.edges.filter(e => ids.has(e.source) && ids.has(e.target));
  return decodeScdl(encodeScdl({ nodes, edges, groups }));
}

const textFields = ['text','prompt','negativePrompt','label'] as const;
const slot = /\{\{([^{}]*)\}\}/g;
export function variableTypes(graph: Graph) {
  const types = new Map<string,string>();
  for (const {data} of graph.nodes) for (const key of textFields) {
    for (const [,token] of (data[key] ?? '').matchAll(slot)) {
      const match = /^([A-Za-z_][\w]{0,63})(?::(string|number|boolean))?$/.exec(token);
      if (!match) throw Error(`Invalid variable: ${token}`);
      const [,name,type='string'] = match;
      if (types.has(name) && types.get(name) !== type) throw Error(`Conflicting types for ${name}`);
      types.set(name,type);
    }
  }
  return types;
}
export const workflowVariables = (g: Graph) => [...variableTypes(g).keys()];

export function expandWorkflow(base: Graph, template: Graph, csv: string, models: readonly CanvasModelSpec[]) {
  const types = variableTypes(template);
  const rows = parseWorkflowCsv(csv,[...types.keys()]);
  const {nodes,edges,groups=[]} = template;
  if (!nodes.length || nodes.length * rows.length > 500 || groups.length * rows.length + (base.groups?.length ?? 0) > 200) throw Error('Limit: 500 new nodes, 200 total groups');
  validateScdlGraph(template, models);
  const x = Math.max(-520,...base.nodes.map(n=>n.position.x)) + 520 - Math.min(...nodes.map(n=>n.position.x));
  const top = Math.min(...nodes.map(n=>n.position.y));
  const height = Math.max(...nodes.map(n=>n.position.y)) - top + 700;
  const next = { nodes: [...base.nodes], edges: [...base.edges], groups: [...(base.groups ?? [])] };
  let remaining = 2_000_000;
  rows.forEach((values,i)=>{
    for (const [name,type] of types) {
      const raw = values.get(name)!;
      const value = type === 'string' ? raw : raw.trim();
      if (!value.trim() || (type === 'boolean' && !/^(true|false)$/.test(value)) ||
          (type === 'number' && (!/^[+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?$/i.test(value) || !Number.isFinite(Number(value))))) {
        throw Error(`CSV row ${i+2}: ${name} requires ${type}`);
      }
      values.set(name,type === 'number' ? String(Number(value)) : value);
    }
    const ids = new Map(nodes.map(n=>[n.id,crypto.randomUUID()]));
    for (const node of nodes) {
      const data = structuredClone(node.data);
      for (const key of textFields) if (data[key]) data[key] = data[key].replace(slot,(_,token:string)=>{
        const value = values.get(token.split(':')[0])!;
        if ((remaining -= value.length) < 0) throw Error('Expanded text too large');
        return value;
      });
      next.nodes.push({...node,id:ids.get(node.id)!,data,position:{x:x+node.position.x,y:node.position.y-top+height*i}});
    }
    for (const e of edges) next.edges.push({...e,id:crypto.randomUUID(),source:ids.get(e.source)!,target:ids.get(e.target)!});
    for (const g of groups) next.groups.push({...structuredClone(g),id:crypto.randomUUID(),memberIds:g.memberIds.map(id=>ids.get(id)!)});
  });
  validateScdlGraph(decodeScdl(encodeScdl(next)),models,base);
  return next;
}

// Rebuild from public enums and catalog ports only. No source strings, IDs or coordinates.
export function portableWorkflow(graph: Graph): Graph {
  const ids = new Map(graph.nodes.map((n,i)=>[n.id,`n${i}`]));
  let count = 0;
  const input = () => `{{input${++count}:string}}`;
  const nodes = graph.nodes.map(({type,data},i)=>{
    const model = STATIC_CANVAS_MODELS.find(m=>m.id===data.modelId);
    if (type==='model' && !model) throw Error('Only catalog models can be shared');
    if (type==='settings') throw Error('Select a group without private settings');
    return canvasNodeSchema.parse({id:`n${i}`,type,position:{x:(i%5)*500,y:Math.floor(i/5)*700},
      data:type==='prompt' ? {text:input()} : type==='media' ? {mediaKind:data.mediaKind} : type==='model' ? {
        modelId:model!.id, ...(data.prompt ? {prompt:input()} : {}), ...(data.negativePrompt ? {negativePrompt:input()} : {}),
        ...(data.aspectRatio ? {aspectRatio:data.aspectRatio} : {}), ...(data.resolution ? {resolution:data.resolution} : {})
      } : {}});
  });
  const edges = graph.edges.map((e,i)=>{
    const target = nodes.find(n=>n.id===ids.get(e.target));
    const model = STATIC_CANVAS_MODELS.find(m=>m.id===target?.data.modelId);
    const port = model?.inputs.find(p=>p.id===e.targetHandle);
    if (e.sourceHandle!=='output' || !port) throw Error('Unsupported shared port');
    return {id:`e${i}`,source:ids.get(e.source)!,sourceHandle:'output',target:target!.id,targetHandle:port.id};
  });
  const groups = (graph.groups ?? []).map((g,i)=>canvasGroupSchema.parse({id:`g${i}`,title:`Group ${i+1}`,kind:'custom',color:g.color,memberIds:g.memberIds.map(id=>ids.get(id))}));
  const safe = {nodes,edges,groups};
  validateScdlGraph(safe,STATIC_CANVAS_MODELS);
  return safe;
}

const fileSchema = z.object({nodes:z.array(canvasNodeSchema).min(1).max(200),edges:z.array(canvasEdgeSchema).max(500),groups:z.array(canvasGroupSchema).max(200)});
// Apply the same boundary to local files and untrusted Server Action arguments.
export function importWorkflow(file: string): Graph {
  if (typeof file !== 'string' || file.length>250_000) throw Error('Invalid workflow size');
  const raw = JSON.parse(file);
  const safe = portableWorkflow(fileSchema.parse(raw));
  if (JSON.stringify(raw)!==JSON.stringify(safe)) throw Error('Import a sanitized Scro workflow file');
  return safe;
}
