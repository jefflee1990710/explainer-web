import { decodeScdl, encodeScdl } from './codec';
import { variableTypes } from './workflows';

// Same-name saves append a revision. Keep the document below MongoDB's size limit.
export const retainedVersions=10;
export function personalKey(owner:string, name:string) {
  if (!owner || typeof name!=='string' || !name.trim() || name.trim().length>80) throw Error('Enter a template name (1–80 characters)');
  return JSON.stringify([owner,name.trim()]);
}
export function personalSnapshot(xml:string) {
  if (typeof xml!=='string' || xml.length>250_000) throw Error('Template exceeds 250k characters');
  const graph=decodeScdl(xml);
  if (!graph.nodes.length || graph.nodes.length>500) throw Error('Expected 1–500 nodes');
  variableTypes(graph);
  const snapshot=encodeScdl(graph);
  if (snapshot.length>250_000) throw Error('Template exceeds 250k characters');
  return snapshot;
}
