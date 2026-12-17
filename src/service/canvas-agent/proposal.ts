import { createHash } from 'node:crypto';
import type { CanvasAgentMessage } from '@/model/canvas';
import type { CanvasAgentGraph, CanvasAgentOp, CanvasGraphDelta, CanvasAgentExecutionRequest } from '@/model/canvas-agent';
import { graphDelta } from './reconcile';
import { IncompleteCanvasEdit } from './commit-check';

export type ProposalMessage = CanvasAgentMessage & {
  proposal?: ReturnType<typeof makeProposal> & Pick<CanvasAgentMessage, 'memory' | 'plan'> & {
    checks?: import('./change-review').CanvasAssertions[];
    userMessageId: CanvasAgentMessage['_id'];
    executionRequest?: CanvasAgentExecutionRequest;
  };
};

// Ignore object key order after saving, while preserving meaningful array order.
function canonical(_key: string, value: unknown) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return value;
  const record = value as Record<string, unknown>;
  return Object.fromEntries(Object.keys(record).sort().map(key => [key, record[key]]));
}

function fingerprint({nodes,edges,groups = []}: CanvasAgentGraph) {
  return createHash('sha256').update(JSON.stringify({nodes,edges,groups}, canonical)).digest('hex');
}

// Group by connectivity on BOTH sides. This keeps cascading removals, replaced inputs,
// frame membership and downstream invalidations inseparable even across unchanged wires.
export function makeProposal(base: CanvasAgentGraph, after: CanvasAgentGraph) {
  const parents = new Map<string,string>();
  function root(key:string) {
    let id = key;
    while (parents.has(id)) id = parents.get(id)!;
    if (id !== key) parents.set(key,id);
    return id;
  }
  function join(a:string,b:string) {
    const left = root(a), right = root(b);
    if (left !== right) parents.set(right,left);
  }
  const delta = graphDelta(base,after);
  for (const graph of [base,after]) {
    for (const e of graph.edges) {
      join('e:'+e.id,'n:'+e.source);
      join('e:'+e.id,'n:'+e.target);
    }
    for (const g of graph.groups ?? []) for (const member of g.memberIds) join('g:'+g.id,'n:'+member);
  }
  const components = new Map<string,string[]>();
  function add(key:string) {
    const id = root(key);
    if (!components.has(id)) components.set(id,[]);
    components.get(id)!.push(key);
  }
  for (const n of delta.nodes) add('n:'+n.id);
  for (const e of delta.edges) add('e:'+e.id);
  for (const g of delta.groups) add('g:'+g.id);
  // A reorder of existing wires is global. Never partially apply it.
  if (delta.edgeOrder) {
    const {before,after} = delta.edgeOrder;
    const old = new Set(before), next = new Set(after);
    if (JSON.stringify(before.filter(id=>next.has(id))) !== JSON.stringify(after.filter(id=>old.has(id)))) {
      components.clear();
      components.set('all',['order']);
    }
  }
  // Preserve omitted fields through BSON (explicit undefined otherwise becomes null).
  return {baseHash:fingerprint(base), changes:JSON.stringify(delta),groups:[...components.values()]};
}

function subset(delta:CanvasGraphDelta, keys:Set<string>) {
  const edges = delta.edges.filter(e=>keys.has('e:'+e.id));
  const added = new Set(edges.filter(e=>!e.before).map(e=>e.id));
  const removed = new Set(edges.filter(e=>!e.after).map(e=>e.id));
  const part:CanvasGraphDelta = {nodes:delta.nodes.filter(n=>keys.has('n:'+n.id)), edges,
    groups:delta.groups.filter(g=>keys.has('g:'+g.id))};
  if (delta.edgeOrder && (added.size || removed.size)) {
    const {before,after} = delta.edgeOrder;
    const order = before.filter(id=>!removed.has(id));
    // Insert new links before their next retained neighbour, preserving rejected links.
    let anchor:string | undefined;
    for (const id of [...after].reverse()) {
      if (added.has(id)) order.splice(anchor === undefined ? order.length : order.indexOf(anchor),0,id);
      if (order.includes(id)) anchor = id;
    }
    part.edgeOrder = {before,after:order};
  }
  return part;
}

export function selectProposal(base:CanvasAgentGraph, proposal:ReturnType<typeof makeProposal>, ids:number[]) {
  if (fingerprint(base) !== proposal.baseHash || !Array.isArray(ids) || !ids.length || new Set(ids).size !== ids.length ||
    ids.some(i=>!Number.isInteger(i) || i<0 || i>=proposal.groups.length)) throw new IncompleteCanvasEdit();
  const full = ids.length === proposal.groups.length;
  const delta:CanvasGraphDelta = JSON.parse(proposal.changes);
  return {full,delta:full ? delta : subset(delta,new Set(ids.flatMap(id=>proposal.groups[id])))};
}

// Derive history from net changes, including implicit removals missing from raw tool calls.
export function proposalOps(delta:CanvasGraphDelta) {
  const ops:CanvasAgentOp[] = [];
  for (const {id,before,after} of delta.nodes) {
    if (!after) ops.push({kind:'remove_node',nodeId:id});
    else if (!before) ops.push({kind:'add_node',node:after});
    else {
      if (JSON.stringify(before.position)!==JSON.stringify(after.position)) ops.push({kind:'move_node',nodeId:id,position:after.position});
      const patch = changedFields(before.data,after.data);
      if (Object.keys(patch).length) ops.push({kind:'update_node',nodeId:id,patch});
    }
  }
  for (const {id,before,after} of delta.edges) {
    if (before) ops.push({kind:'remove_edge',edgeId:id});
    if (after) ops.push({kind:'add_edge',edge:after});
  }
  for (const {id,before,after} of delta.groups) {
    if (!after) ops.push({kind:'remove_group',groupId:id});
    else if (!before) ops.push({kind:'add_group',group:after});
    else ops.push({kind:'update_group',groupId:id,patch:changedFields(before,after)});
  }
  return ops;
}

function changedFields<T extends object>(before:T,after:T) {
  const keys = new Set([...Object.keys(before),...Object.keys(after)]);
  return Object.fromEntries([...keys].filter(key=>JSON.stringify(Reflect.get(before,key))!==JSON.stringify(Reflect.get(after,key)))
    .map(key=>[key,Reflect.get(after,key)]));
}

export function proposalScope(proposal:NonNullable<ProposalMessage['proposal']>) {
  const delta:CanvasGraphDelta = JSON.parse(proposal.changes);
  return proposal.groups.map(keys=> {
    const ops = proposalOps(proposal.groups.length===1 ? delta : subset(delta,new Set(keys)));
    return {ops, reorder:keys.includes('order')};
  });
}
