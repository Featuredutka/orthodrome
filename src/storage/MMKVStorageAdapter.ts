import type { StorageAdapter } from './adapters';

/**
 * Default {@link StorageAdapter} backed by `react-native-mmkv` (a peer
 * dependency). MMKV is synchronous and extremely fast, which suits our
 * frequent, small state writes (queue + per-region progress).
 *
 * If you don't want MMKV, inject any other {@link StorageAdapter} via config —
 * e.g. an AsyncStorage-backed one or {@link InMemoryStorageAdapter}.
 */
export class MMKVStorageAdapter implements StorageAdapter {
  private readonly mmkv: {
    getString(key: string): string | undefined;
    set(key: string, value: string): void;
    delete(key: string): void;
  };

  constructor(id: string = 'orthodrome') {
    let MMKV: new (config: { id: string }) => MMKVStorageAdapter['mmkv'];
    try {
      // @ts-ignore optional peer dependency, resolved by Metro at bundle time
      MMKV = require('react-native-mmkv').MMKV;
    } catch {
      throw new Error(
        '[orthodrome] "react-native-mmkv" is required for the default storage ' +
          'adapter. Install it, or inject a custom StorageAdapter via config.'
      );
    }
    this.mmkv = new MMKV({ id });
  }

  getString(key: string): string | undefined {
    return this.mmkv.getString(key);
  }

  set(key: string, value: string): void {
    this.mmkv.set(key, value);
  }

  delete(key: string): void {
    this.mmkv.delete(key);
  }
}
