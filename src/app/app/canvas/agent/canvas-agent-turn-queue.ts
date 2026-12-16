import type { SendCanvasAgentMessageInput } from '@/presentation/actions/canvas-agent';

export type QueuedCanvasAgentTurn = { id: number; input: SendCanvasAgentMessageInput };
type QueueSnapshot = {
  waiting: readonly QueuedCanvasAgentTurn[];
  active: QueuedCanvasAgentTurn | null;
  failed: QueuedCanvasAgentTurn | null;
  provisional: string;
};

// Own immutable drafts and serialize the entire workspace save/apply boundary.
export class CanvasAgentTurnQueue {
  private snapshot: QueueSnapshot = { waiting: [], active: null, failed: null, provisional: '' };
  private listeners = new Set<() => void>();
  private nextId = 0;
  private enabled = false;
  private run?: (input: SendCanvasAgentMessageInput, onText: (text: string) => void) => Promise<boolean>;
  private canStart: () => boolean = () => false;
  getSnapshot = () => this.snapshot;
  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => { this.listeners.delete(listener); };
  };
  private update(patch: Partial<QueueSnapshot>) {
    this.snapshot = { ...this.snapshot, ...patch };
    this.listeners.forEach(listener => listener());
  }
  configure(run: NonNullable<CanvasAgentTurnQueue['run']>, canStart: () => boolean) {
    this.enabled = true;
    this.run = run;
    this.canStart = canStart;
    this.kick();
  }
  // Effect cleanup pauses dispatch without cancelling an accepted server request.
  // configure reactivates the same queue during Strict Mode effect replay.
  deactivate() {
    this.enabled = false;
  }
  enqueue(input: SendCanvasAgentMessageInput) {
    const turn = { id: ++this.nextId, input: structuredClone(input) };
    this.update({ waiting: [...this.snapshot.waiting, turn] });
    this.kick();
  }
  remove(id: number) {
    this.update({ waiting: this.snapshot.waiting.filter(turn => turn.id !== id) });
  }
  skip() {
    if (!this.snapshot.failed) return false;
    this.update({ failed: null, provisional: '' });
    this.kick();
    return true;
  }
  retry() {
    const failed = this.snapshot.failed;
    return failed ? this.replaceFailed(failed.input) : false;
  }
  replaceFailed(input: SendCanvasAgentMessageInput) {
    const { failed, waiting } = this.snapshot;
    if (!failed || failed.input.canvasId !== input.canvasId) return false;
    // Keep the same logical turn ahead of all its dependents, even while locked.
    const replacement = { id: failed.id, input: structuredClone(input) };
    this.update({ failed: null, waiting: [replacement, ...waiting], provisional: '' });
    this.kick();
    return true;
  }
  kick() {
    const { active, failed, waiting } = this.snapshot;
    if (!this.enabled || active || failed || !waiting.length || !this.run || !this.canStart()) return;
    const turn = waiting[0];
    this.update({ active: turn, waiting: waiting.slice(1), provisional: '' });
    // Each retry has a fresh object, so stale streaming callbacks cannot overwrite it.
    const onText = (text: string) => {
      if (this.snapshot.active === turn) this.update({ provisional: text });
    };
    // Clone again so a transport cannot mutate the saved retry input.
    Promise.resolve().then(() => {
      // Unmount can happen between reserving a turn and the dispatch microtask.
      if (!this.enabled) {
        this.update({ active: null, waiting: [turn, ...this.snapshot.waiting], provisional: '' });
        return undefined;
      }
      return this.run!(structuredClone(turn.input), onText);
    }).catch(() => false).then(ok => {
      if (ok === undefined) return;
      this.update({ active: null, failed: ok ? null : turn, provisional: '' });
      if (ok) this.kick();
    });
  }
}
