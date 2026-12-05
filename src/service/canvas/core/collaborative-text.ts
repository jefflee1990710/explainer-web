import type * as Y from "yjs";

// Preserve unchanged CRDT characters so concurrent inserts and relative cursors survive.
export function replaceCollaborativeText(text: Y.Text, next: string): void {
  const previous = text.toString();
  if (previous === next) return;
  let start = 0;
  while (start < previous.length && start < next.length && previous[start] === next[start]) start++;
  let end = 0;
  while (end < previous.length - start && end < next.length - start && previous[previous.length - end - 1] === next[next.length - end - 1]) end++;
  const apply = () => {
    const removed = previous.length - start - end;
    if (removed) text.delete(start, removed);
    const inserted = next.slice(start, next.length - end);
    if (inserted) text.insert(start, inserted);
  };
  if (text.doc) text.doc.transact(apply, "local-prompt");
  else apply();
}
