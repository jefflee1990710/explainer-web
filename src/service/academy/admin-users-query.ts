import type { Document, ObjectId } from "mongodb";
import { LEGACY_CREDIT_TO_USD_RATE, USD_SCALE } from "@/service/billing/usd";
import { USERS_PAGE_SIZE, type UsersSort } from "./admin-users-pagination";

export type AdminUserRow = {
  _id: ObjectId;
  name?: string;
  email?: string;
  createdAt?: Date;
  remainingUsd: number;
  totalTopupUsd: number;
  topupHistoryIncomplete: boolean;
};

// Match Number.isFinite and Math.round in resolveUserUsdBalance, not Mongo's bankers rounding.
function finiteNumber(value: string): Document {
  return { $and: [{ $isNumber: value }, { $gt: [value, -Infinity] }, { $lt: [value, Infinity] }] };
}
function roundUsd(value: Document | string): Document {
  return { $divide: [{ $floor: { $add: [{ $multiply: [value, USD_SCALE] }, 0.5] } }, USD_SCALE] };
}
function legacyUsd(value: string): Document {
  return { $cond: [{ $and: [finiteNumber(value), { $gt: [value, 0] }] }, roundUsd({ $multiply: [value, LEGACY_CREDIT_TO_USD_RATE] }), 0] };
}

export function buildAdminUsersPipeline(page: number, order: UsersSort): Document[] {
  const pagination: Document[] = [{ $sort: { [order.sort]: order.direction === "asc" ? 1 : -1, _id: order.direction === "asc" ? 1 : -1 } }, { $skip: (page - 1) * USERS_PAGE_SIZE }, { $limit: USERS_PAGE_SIZE }];
  return [
    { $project: { name: 1, email: 1, createdAt: 1, clerkUserId: 1, processedCheckoutIds: 1,
      remainingUsd: { $cond: [finiteNumber("$creditUsd"), roundUsd("$creditUsd"), legacyUsd("$credits")] } } },
    // Only total-topup sorting needs the join across all users; other sorts join the bounded page.
    ...(order.sort === "totalTopupUsd" ? [] : pagination),
    { $lookup: {
      from: "creditLots", localField: "clerkUserId", foreignField: "clerkUserId",
      let: { checkouts: { $ifNull: ["$processedCheckoutIds", []] } },
      pipeline: [
        { $match: { source: "pack", $expr: { $in: ["$sourceId", "$$checkouts"] } } },
        { $sort: { createdAt: 1, _id: 1 } },
        { $group: { _id: "$sourceId", amountPaidCents: { $first: "$amountPaidCents" },
          original: { $first: { $cond: [finiteNumber("$creditUsdOriginal"), roundUsd("$creditUsdOriginal"), legacyUsd("$creditsOriginal")] } },
          hasOriginal: { $first: { $or: [finiteNumber("$creditUsdOriginal"), finiteNumber("$creditsOriginal")] } } } },
        { $group: { _id: null,
          total: { $sum: { $cond: [{ $and: [{ $gt: ["$amountPaidCents", 0] }, { $gt: ["$original", 0] }] }, "$original", 0] } },
          recorded: { $addToSet: { $cond: ["$hasOriginal", "$_id", null] } } } },
      ], as: "topups",
    } },
    { $set: {
      totalTopupUsd: roundUsd({ $ifNull: [{ $arrayElemAt: ["$topups.total", 0] }, 0] }),
      topupHistoryIncomplete: { $gt: [{ $size: { $setDifference: [{ $ifNull: ["$processedCheckoutIds", []] }, { $ifNull: [{ $arrayElemAt: ["$topups.recorded", 0] }, []] }] } }, 0] },
    } },
    ...(order.sort === "totalTopupUsd" ? pagination : []),
    { $project: { _id: 1, name: 1, email: 1, createdAt: 1, remainingUsd: 1, totalTopupUsd: 1, topupHistoryIncomplete: 1 } },
  ];
}
