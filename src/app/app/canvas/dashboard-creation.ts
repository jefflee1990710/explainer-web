import type { CanvasStarterTemplateId } from '@/service/canvas/core/templates';

export type DashboardEntry = CanvasStarterTemplateId | 'blank';

export async function createOnce(
  lock: { current: boolean },
  entry: DashboardEntry,
  setCreating: (entry: DashboardEntry | null) => void,
  request: () => Promise<string | undefined>,
  open: (id: string) => void,
) {
  // Guard even a second event before React commits the disabled buttons.
  if (lock.current) return;
  lock.current = true;
  setCreating(entry);
  try {
    const id = await request();
    if (!id) throw new Error('Canvas unavailable');
    // Successful creation stays locked until the navigation transition commits.
    open(id);
  } catch (error) {
    lock.current = false;
    setCreating(null);
    throw error;
  }
}
