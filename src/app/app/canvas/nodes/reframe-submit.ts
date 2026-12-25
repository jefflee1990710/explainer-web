// Only submit when the server quote matches the estimate captured at click time.
export async function submitReframe(input: {
  expected: number;
  current: () => boolean;
  quote: () => Promise<{ quoteId: string; costUsd: number }>;
  confirm: (id: string) => Promise<unknown>;
  refresh: () => void;
}) {
  if (!input.current()) return 'stale';
  const quote = await input.quote();
  if (!input.current()) return 'stale';
  if (!(input.expected > 0) || quote.costUsd !== input.expected) return 'price';
  try {
    await input.confirm(quote.quoteId);
    return 'ok';
  } finally {
    // A lost response can still mean a committed job. Never retry a charge here.
    input.refresh();
  }
}
