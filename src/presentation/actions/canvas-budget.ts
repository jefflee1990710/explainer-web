'use server';

import { ObjectId } from 'mongodb';
import { canvasProjectsCollection } from '@/dao';
import type { CanvasBudget } from '@/model/canvas-budget';
import { requireAppUser } from '@/service/auth';
import { parseCanvasBudget } from '@/service/canvas/execution/jobs/budget';
import { canvasMemberFilter } from '@/service/canvas/sharing/access';

// Members can inspect the limits. Only the owner can change them, outside graph saves.
export async function readCanvasBudgetAction(canvasId:string) {
  const {clerkUserId} = await requireAppUser();
  const projects = await canvasProjectsCollection();
  const project = await projects.findOne<{clerkUserId:string;executionBudget?:unknown}>(
    {_id:new ObjectId(canvasId),...canvasMemberFilter(clerkUserId)}, {projection:{clerkUserId:1,executionBudget:1}});
  if (!project) throw new Error('找不到畫布專案');
  return {canEdit:project.clerkUserId === clerkUserId,limits:parseCanvasBudget(project.executionBudget)};
}

export async function saveCanvasBudgetAction(canvasId:string, limits:CanvasBudget) {
  const {clerkUserId} = await requireAppUser();
  const budget = parseCanvasBudget(limits);
  const projects = await canvasProjectsCollection();
  const result = await projects.updateOne({_id:new ObjectId(canvasId),clerkUserId},
    Object.keys(budget).length ? {$set:{executionBudget:budget}} : {$unset:{executionBudget:''}});
  if (!result.matchedCount) throw new Error('只有畫布擁有者可以變更預算');
}
