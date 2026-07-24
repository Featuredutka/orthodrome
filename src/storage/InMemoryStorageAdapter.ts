import type { StorageAdapter } from './adapters';

/**
 * In-memory {@link StorageAdapter}. Primarily for tests and SSR/web previews,
 * but also a safe fallback when no native KV store is available.
 * Not durable across process restarts.
 */
export class InMemoryStorageAdapter implements StorageAdapter {
  private readonly map = new Map<string, string>();

  getString(key: string): string | undefined {
    return this.map.get(key);
  }

  set(key: string, value: string): void {
    this.map.set(key, value);
  }

  delete(key: string): void {
    this.map.delete(key);
  }
}
