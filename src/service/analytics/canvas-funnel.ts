import { uxEventsCollection } from '@/dao/ux-events';
import { CANVAS_MILESTONES, WORKFLOW_EVENTS } from '@/model/ux-event';

// Aggregate in Mongo, never ship account identifiers or individual events to the panel.
export async function canvasFunnel() {
  const names = [...WORKFLOW_EVENTS, ...CANVAS_MILESTONES];
  const rows = await (await uxEventsCollection()).aggregate<{ _id: string; users: number; events: number }>([
    { $match: { clerkUserId: { $type: 'string', $ne: '' }, $or: [
      { event: { $in: [...CANVAS_MILESTONES, 'workflow_insufficient_credit'] }, source: 'server' },
      { event: { $in: WORKFLOW_EVENTS.filter(name => name !== 'workflow_insufficient_credit') } },
    ] } },
    { $group: { _id: { event: '$event', user: '$clerkUserId' }, events: { $sum: 1 } } },
    { $group: { _id: '$_id.event', users: { $sum: 1 }, events: { $sum: '$events' } } },
  ]).toArray();
  return names.map(event => {
    const row = rows.find(r => r._id === event);
    return { event, users: row?.users ?? 0, events: row?.events ?? 0 };
  });
}
