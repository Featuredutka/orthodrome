import { describe, it, expect } from '@jest/globals';
import { Orthodrome } from '../Orthodrome';
import { resolveConfig } from '../config/OrthodromeConfig';
import { DownloadQueue } from '../queue/DownloadQueue';
import { ProgressStore } from '../progress/ProgressStore';
import { InMemoryStorageAdapter } from '../storage/InMemoryStorageAdapter';
import type {
  ArchiveAdapter,
  FileSystemAdapter,
  NetworkAdapter,
} from '../storage/adapters';

/* ------------------------------------------------------------------ fakes -- */

/** In-memory filesystem shared by the fake network + archive. */
class FakeFileSystem implements FileSystemAdapter {
  readonly sizes = new Map<string, number>();
  readonly texts = new Map<string, string>();
  constructor(private readonly root = '/base') {}

  baseDir(): string {
    return this.root;
  }
  async exists(path: string): Promise<boolean> {
    return this.sizes.has(path) || this.texts.has(path);
  }
  async size(path: string): Promise<number> {
    return this.sizes.get(path) ?? this.texts.get(path)?.length ?? 0;
  }
  async readFile(path: string): Promise<string> {
    const text = this.texts.get(path);
    if (text === undefined) {
      throw new Error(`ENOENT: ${path}`);
    }
    return text;
  }
  async writeFile(path: string, data: string): Promise<void> {
    this.texts.set(path, data);
    this.sizes.set(path, data.length);
  }
  async unlink(path: string): Promise<void> {
    this.sizes.delete(path);
    this.texts.delete(path);
    // Directory semantics: remove children too.
    for (const key of [...this.sizes.keys(), ...this.texts.keys()]) {
      if (key.startsWith(`${path}/`)) {
        this.sizes.delete(key);
        this.texts.delete(key);
      }
    }
  }
  async mkdir(): Promise<void> {}
  async moveFile(from: string, to: string): Promise<void> {
    const s = this.sizes.get(from);
    const t = this.texts.get(from);
    if (s !== undefined) this.sizes.set(to, s);
    if (t !== undefined) this.texts.set(to, t);
    this.sizes.delete(from);
    this.texts.delete(from);
  }
  async appendFrom(chunkPath: string, targetPath: string): Promise<void> {
    const add = this.sizes.get(chunkPath) ?? 0;
    this.sizes.set(targetPath, (this.sizes.get(targetPath) ?? 0) + add);
    this.sizes.delete(chunkPath);
  }
  /** test helper */
  setSize(path: string, n: number): void {
    this.sizes.set(path, n);
  }
}

class FakeNetwork implements NetworkAdapter {
  constructor(
    private readonly fs: FakeFileSystem,
    private readonly total: number
  ) {}
  async headContentLength(): Promise<number | null> {
    return this.total;
  }
  async downloadRange(
    _url: string,
    toPath: string,
    start: number,
    end: number
  ): Promise<void> {
    this.fs.setSize(toPath, end - start + 1);
  }
}

class FakeArchive implements ArchiveAdapter {
  constructor(private readonly fs: FakeFileSystem) {}
  async unzip(
    source: string,
    targetDir: string,
    onProgress?: (p: number) => void
  ): Promise<void> {
    const regionId = source
      .split('/')
      .pop()!
      .replace(/\.zip$/, '');
    await this.fs.writeFile(
      `${targetDir}/${regionId}/metadata.json`,
      JSON.stringify({ tiles: ['{z}/{x}/{y}.pbf'] })
    );
    onProgress?.(0.5);
    onProgress?.(1);
  }
}

function buildOrthodrome(total = 5 * 1024 * 1024) {
  const fs = new FakeFileSystem();
  const storage = new InMemoryStorageAdapter();
  const instance = new Orthodrome({
    serverBaseUrl: 'https://cdn.example.com/maps/',
    regions: [{ id: 'germany', country: 'de' }],
    adapters: {
      storage,
      fileSystem: fs,
      network: new FakeNetwork(fs, total),
      archive: new FakeArchive(fs),
    },
  });
  return { instance, fs, storage };
}

const waitFor = <T,>(
  subscribe: (resolve: (v: T) => void) => () => void,
  ms = 4000
) =>
  new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('timeout')), ms);
    const off = subscribe((v) => {
      clearTimeout(timer);
      off();
      resolve(v);
    });
  });

/* ------------------------------------------------------------------ tests -- */

describe('resolveConfig', () => {
  it('applies defaults and builds archive URLs', () => {
    const cfg = resolveConfig({
      serverBaseUrl: 'https://cdn.example.com/maps',
      regions: [{ id: 'germany' }],
      adapters: {
        storage: new InMemoryStorageAdapter(),
        fileSystem: new FakeFileSystem(),
        network: new FakeNetwork(new FakeFileSystem(), 1),
        archive: new FakeArchive(new FakeFileSystem()),
      },
    });
    expect(cfg.chunkSize).toBe(2 * 1024 * 1024);
    expect(cfg.maxRetries).toBe(5);
    expect(cfg.archiveUrl('germany')).toBe(
      'https://cdn.example.com/maps/germany/rlp.zip'
    );
    expect(cfg.zipPath('germany')).toBe('/base/germany.zip');
  });

  it('throws without a serverBaseUrl', () => {
    // @ts-expect-error intentionally invalid
    expect(() => resolveConfig({})).toThrow();
  });

  it('rejects duplicate region ids', () => {
    expect(() =>
      resolveConfig({
        serverBaseUrl: 'https://x/',
        regions: [{ id: 'a' }, { id: 'a' }],
        adapters: {
          storage: new InMemoryStorageAdapter(),
          fileSystem: new FakeFileSystem(),
          network: new FakeNetwork(new FakeFileSystem(), 1),
          archive: new FakeArchive(new FakeFileSystem()),
        },
      })
    ).toThrow(/Duplicate region/);
  });
});

describe('DownloadQueue', () => {
  it('is ordered, de-duplicated and persistent', () => {
    const storage = new InMemoryStorageAdapter();
    const q = new DownloadQueue(storage);
    expect(q.enqueue('a')).toBe(true);
    expect(q.enqueue('a')).toBe(false); // dedupe
    q.enqueue('b');
    q.enqueue('c');
    expect(q.toArray()).toEqual(['a', 'b', 'c']);
    expect(q.remove('b')).toBe(true);
    expect(q.toArray()).toEqual(['a', 'c']);
    expect(q.pop()).toBe('a');

    // Rehydrate from the same storage.
    const q2 = new DownloadQueue(storage);
    q2.hydrate();
    expect(q2.toArray()).toEqual(['c']);
  });
});

describe('ProgressStore', () => {
  it('persists and settles transient statuses on hydrate', () => {
    const storage = new InMemoryStorageAdapter();
    const store = new ProgressStore(storage);
    store.update('germany', { status: 'downloading', downloadProgress: 0.4 });

    const reloaded = new ProgressStore(storage);
    reloaded.hydrate();
    const state = reloaded.get('germany');
    expect(state.status).toBe('idle'); // transient -> resting
    expect(state.downloadProgress).toBeCloseTo(0.4); // partial preserved for resume
  });

  it('restores a fully-downloaded region as ready', () => {
    const storage = new InMemoryStorageAdapter();
    const store = new ProgressStore(storage);
    store.update('germany', {
      status: 'unpacking',
      downloadProgress: 1,
      unpackProgress: 1,
    });
    const reloaded = new ProgressStore(storage);
    reloaded.hydrate();
    expect(reloaded.get('germany').status).toBe('ready');
  });
});

describe('Orthodrome end-to-end (fake adapters)', () => {
  it('downloads, unpacks and marks a region ready', async () => {
    const { instance, fs } = buildOrthodrome();
    await instance.init();

    const ready = waitFor<string>((resolve) =>
      instance.on('region:ready', ({ region }) => resolve(region))
    );
    instance.enqueue('germany');
    const region = await ready;

    expect(region).toBe('germany');
    const state = instance.getRegionState('germany');
    expect(state.status).toBe('ready');
    expect(state.downloadProgress).toBe(1);
    expect(state.unpackProgress).toBe(1);
    expect(instance.getQueue()).toEqual([]);

    // Metadata was rewritten to a local file:// tile path; zip cleaned up.
    const metadata = JSON.parse(
      await fs.readFile('/base/germany/metadata.json')
    );
    expect(metadata.tiles[0]).toMatch(/^file:\/\/\/base\/germany\//);
    expect(await fs.exists('/base/germany.zip')).toBe(false);
  });

  it('resumes a partially-downloaded archive', async () => {
    const total = 5 * 1024 * 1024;
    const { instance, fs } = buildOrthodrome(total);
    // Pretend 2 MiB were already fetched before a crash.
    fs.setSize('/base/germany.zip', 2 * 1024 * 1024);
    await instance.init();

    const ready = waitFor<string>((resolve) =>
      instance.on('region:ready', ({ region }) => resolve(region))
    );
    instance.enqueue('germany');
    await ready;

    expect(instance.getRegionState('germany').status).toBe('ready');
  });

  it('removes a downloaded region and clears its state', async () => {
    const { instance, fs } = buildOrthodrome();
    await instance.init();
    const ready = waitFor<string>((resolve) =>
      instance.on('region:ready', ({ region }) => resolve(region))
    );
    instance.enqueue('germany');
    await ready;

    await instance.remove('germany');
    expect(instance.getRegionState('germany').status).toBe('idle');
    expect(await fs.exists('/base/germany/metadata.json')).toBe(false);
  });
});
