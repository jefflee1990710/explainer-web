export function trialDay(now: Date) {
  return new Date(+now + 8 * 3600000).toISOString().slice(0, 10);
}

// Shared networks and devices should not be barred permanently.
export function trialClaimFilter(clerkUserId: string, emailHash: string, ipHash: string, deviceHash: string, now: Date) {
  const createdAt = { $gt: new Date(+now - 86400000) };
  return { $or: [{ clerkUserId }, { emailHash }, { ipHash, createdAt }, { deviceHash, createdAt }] };
}
