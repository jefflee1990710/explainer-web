export type ReviewStatus = 'draft' | 'pending' | 'approved' | 'changes';
export type ReviewAction = { type: 'comment'; nodeId: string; seconds?: number; text: string } | { type: Exclude<ReviewStatus, 'draft'> | 'publish' };
export type OutputLock = {nodeId:string; version:number};
export type OutputLockAction = {type:'lock'|'unlock'; nodeId:string};
export type ReviewState = {
  version: number;
  revision: number;
  status: ReviewStatus;
  published?: boolean;
  events: ((ReviewAction | OutputLockAction) & { name: string; at: string; client?:true })[];
};
export type ReviewAsset = { kind: 'image' | 'video'; url: string };
export type ReviewPanelData = ReviewState & {
  owner: boolean;
  outputLocks: OutputLock[];
  lockableIds: string[];
  nodes: { id: string; label: string; video: boolean; asset: ReviewAsset | null }[];
};
export type ClientReview = Pick<ReviewState, 'version' | 'status' | 'published'> & ReviewAsset & { allowComments?:true };
export type ClientComment = { nickname:string; text:string; seconds?:number };
