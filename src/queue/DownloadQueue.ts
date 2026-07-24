import type { StorageAdapter } from '../storage/adapters';

const STORAGE_KEY = 'orthodrome:queue';

/**
 * Ordered, de-duplicated, persistent download queue.
 *
 * Replaces the original array queue: membership is O(1) via a Set, ordering is
 * preserved in an array, and the whole queue is mirrored to a
 * {@link StorageAdapter} so pending downloads survive app restarts. FIFO by
 * default; `head()` is the region the engine works on next.
 */
export class DownloadQueue {
  private order: string[] = [];
  private readonly members = new Set<string>();

  constructor(
    private readonly storage: StorageAdapter,
    private readonly onChange?: (queue: string[]) => void
  ) {}

  /** Load persisted queue into memory. Call once during init. */
  hydrate(): void {
    this.order = [];
    this.members.clear();
    const raw = this.storage.getString(STORAGE_KEY);
    if (raw) {
      try {
        const parsed = JSON.parse(raw) as string[];
        for (const id of parsed) {
          if (!this.members.has(id)) {
            this.members.add(id);
            this.order.push(id);
          }
        }
      } catch {
        this.storage.delete(STORAGE_KEY);
      }
    }
  }

  /** Append a region if not already present. Returns true when added. */
  enqueue(id: string): boolean {
    if (this.members.has(id)) {
      return false;
    }
    this.members.add(id);
    this.order.push(id);
    this.commit();
    return true;
  }

  /** The next region to process, or undefined when empty. */
  head(): string | undefined {
    return this.order[0];
  }

  /** Remove and return the head region. */
  pop(): string | undefined {
    const id = this.order.shift();
    if (id !== undefined) {
      this.members.delete(id);
      this.commit();
    }
    return id;
  }

  /** Remove a specific region wherever it sits in the queue. */
  remove(id: string): boolean {
    if (!this.members.has(id)) {
      return false;
    }
    this.members.delete(id);
    this.order = this.order.filter((entry) => entry !== id);
    this.commit();
    return true;
  }

  has(id: string): boolean {
    return this.members.has(id);
  }

  get length(): number {
    return this.order.length;
  }

  toArray(): string[] {
    return [...this.order];
  }

  private commit(): void {
    this.storage.set(STORAGE_KEY, JSON.stringify(this.order));
    this.onChange?.(this.toArray());
  }
}
