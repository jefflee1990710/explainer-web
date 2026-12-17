import type { ObjectId } from 'mongodb';
import type { CanvasProject } from './canvas';

export type PlazaDraft = { title: string; description: string; coverId: string; resultId: string };
export type PlazaInput = PlazaDraft & { revision: string; version: string | null; confirmed: boolean };
export type PlazaMedia = { kind: 'image' | 'video'; url: string };

// Only graph is passed to createCanvasProject. Display assets stay outside it.
export type CanvasPublication = PlazaDraft & {
  _id: ObjectId;
  version: ObjectId;
  coverUrl: string;
  result: PlazaMedia;
  graph: Required<Pick<CanvasProject, 'title' | 'nodes' | 'edges' | 'groups'>>;
};
