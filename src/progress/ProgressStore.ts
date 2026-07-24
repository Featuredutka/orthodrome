import type { RegionState, RegionStatus } from '../types';
import type { StorageAdapter } from '../storage/adapters';

const STORAGE_KEY = 'orthodrome:progress';

/**
 * Durable, in-memory-cached store of per-region {@link RegionState}.
 *
 * Backed by a {@link StorageAdapter} so progress survives app restarts — a
 * partially downloaded map resumes exactly where it left off. All reads are
 * served from the in-memory cache; writes are mirrored to storage.
 */
export class ProgressStore {
  private readonly states = new Map<string, RegionState>();

  constructor(private readonly storage: StorageAdapter) {}

  /** Load persisted state into memory. Call once during init. */
  hydrate(): void {
    this.states.clear();
    const raw = this.storage.getString(STORAGE_KEY);
    if (!raw) {
      return;
    }
    try {
      const parsed = JSON.parse(raw) as RegionState[];
      for (const state of parsed) {
        // Never rehydrate transient statuses as "in flight": a process that
        // died mid-download should resume from a resting state.
        this.states.set(state.id, this.settle(state));
      }
    } catch {
      // Corrupt state — start clean rather than crash.
      this.storage.delete(STORAGE_KEY);
    }
  }

  /** Coerce transient statuses to resting ones after a cold start. */
  private settle(state: RegionState): RegionState {
    if (state.status === 'ready' || state.status === 'error') {
      return state;
    }
    // A map that had finished unpacking (both at 1) is ready; otherwise idle
    // but keep any partial download progress so it resumes.
    if (state.downloadProgress >= 1 && state.unpackProgress >= 1) {
      return { ...state, status: 'ready' };
    }
    return { ...state, status: 'idle' };
  }

  get(id: string): RegionState {
    return (
      this.states.get(id) ?? {
        id,
        status: 'idle',
        downloadProgress: 0,
        unpackProgress: 0,
        updatedAt: 0,
      }
    );
  }

  all(): RegionState[] {
    return Array.from(this.states.values());
  }

  /** Merge a partial update into a region's state and persist. */
  update(id: string, patch: Partial<Omit<RegionState, 'id'>>): RegionState {
    const next: RegionState = {
      ...this.get(id),
      ...patch,
      id,
      updatedAt: Date.now(),
    };
    this.states.set(id, next);
    this.persist();
    return next;
  }

  setStatus(id: string, status: RegionStatus, error?: string): RegionState {
    return this.update(id, { status, error });
  }

  remove(id: string): void {
    this.states.delete(id);
    this.persist();
  }

  private persist(): void {
    this.storage.set(
      STORAGE_KEY,
      JSON.stringify(Array.from(this.states.values()))
    );
  }
}
