/**
 * Mock backend for the demo.
 *
 * Implements Orthodrome's real adapter interfaces with in-memory, delay-based
 * fakes so the full download → unpack → ready pipeline runs live on any
 * platform — no map server, no native peer deps, no device required.
 *
 * In a real app you'd omit `adapters` entirely (to use the MMKV/RNFS/blob-util/
 * zip-archive defaults) and point `serverBaseUrl` at your tile CDN.
 */
import {
  InMemoryStorageAdapter,
  RNFSNetworkAdapter,
  type ArchiveAdapter,
  type FileSystemAdapter,
  type NetworkAdapter,
  type OrthodromeConfig,
  type RegionDescriptor,
  type StyleConfig,
} from 'orthodrome';
import osmLiberty from './assets/osm-liberty.json';
import regionLayers from './assets/region_layers_template.json';

/**
 * Style composition (same approach as the reference app): the osm-liberty base
 * style plus a per-region layer template. `layerKeys` fills the `LAYER_ID`
 * placeholder so each region's layers get a unique id.
 */
const style: StyleConfig = {
  template: osmLiberty,
  layerTemplate: regionLayers,
  layerKeys: { germany: 6, austria: 1, switzerland: 9 },
};

export const DEMO_REGIONS: RegionDescriptor[] = [
  { id: 'germany', country: 'de', sizeMb: 6 },
  { id: 'austria', country: 'at', sizeMb: 6 },
  { id: 'switzerland', country: 'ch', sizeMb: 6 },
];

const TOTAL_BYTES = 6 * 1024 * 1024; // simulated archive size per region
const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

/** In-memory filesystem shared by the mock network + archive. */
class MockFileSystem implements FileSystemAdapter {
  private readonly sizes = new Map<string, number>();
  private readonly texts = new Map<string, string>();

  baseDir(): string {
    return '/demo';
  }
  async exists(path: string): Promise<boolean> {
    return this.sizes.has(path) || this.texts.has(path);
  }
  async size(path: string): Promise<number> {
    return this.sizes.get(path) ?? this.texts.get(path)?.length ?? 0;
  }
  async readFile(path: string): Promise<string> {
    const text = this.texts.get(path);
    if (text === undefined) throw new Error(`ENOENT: ${path}`);
    return text;
  }
  async writeFile(path: string, data: string): Promise<void> {
    this.texts.set(path, data);
    this.sizes.set(path, data.length);
  }
  async unlink(path: string): Promise<void> {
    this.sizes.delete(path);
    this.texts.delete(path);
    for (const key of [...this.sizes.keys(), ...this.texts.keys()]) {
      if (key.startsWith(`${path}/`)) {
        this.sizes.delete(key);
        this.texts.delete(key);
      }
    }
  }
  async mkdir(): Promise<void> {}
  async appendFrom(chunkPath: string, targetPath: string): Promise<void> {
    const add = this.sizes.get(chunkPath) ?? 0;
    this.sizes.set(targetPath, (this.sizes.get(targetPath) ?? 0) + add);
    this.sizes.delete(chunkPath);
  }
  setSize(path: string, n: number): void {
    this.sizes.set(path, n);
  }
}

class MockNetwork implements NetworkAdapter {
  constructor(private readonly fs: MockFileSystem) {}
  async headContentLength(): Promise<number | null> {
    await sleep(150);
    return TOTAL_BYTES;
  }
  async downloadRange(
    _url: string,
    toPath: string,
    start: number,
    end: number
  ): Promise<void> {
    await sleep(120); // simulate a chunk transfer
    this.fs.setSize(toPath, end - start + 1);
  }
}

class MockArchive implements ArchiveAdapter {
  constructor(private readonly fs: MockFileSystem) {}
  async unzip(
    source: string,
    targetDir: string,
    onProgress?: (p: number) => void
  ): Promise<void> {
    const regionId = source
      .split('/')
      .pop()!
      .replace(/\.zip$/, '');
    for (const p of [0.25, 0.5, 0.75, 1]) {
      await sleep(180);
      onProgress?.(p);
    }
    await this.fs.writeFile(
      `${targetDir}/${regionId}/metadata.json`,
      JSON.stringify({ tiles: ['{z}/{x}/{y}.pbf'] })
    );
  }
}

/**
 * Real demo config: downloads from the live CDN.
 *
 * Uses RNFS for downloads instead of the blob-util default — more reliable on
 * Android (avoids "Download interrupted."). Storage/filesystem/archive keep
 * their defaults (MMKV / RNFS / zip-archive).
 */
export function createDemoConfig(): OrthodromeConfig {
  return {
    serverBaseUrl:
      'https://cdn.rundholzportal.de/rupo2_logistics/maps/countries_new/',
    regions: DEMO_REGIONS,
    chunkSize: 512 * 1024, // smaller chunks → smoother progress in the demo
    debug: true, // stream the full pipeline to the Metro console
    style,
    adapters: {
      network: new RNFSNetworkAdapter(),
    },
  };
}

/**
 * Fully-simulated config: no server, no native modules. Swap `createDemoConfig`
 * for this in `App.tsx` to run the pipeline entirely offline (e.g. on web).
 */
export function createMockConfig(): OrthodromeConfig {
  const fs = new MockFileSystem();
  return {
    serverBaseUrl: 'https://demo.local/maps/',
    regions: DEMO_REGIONS,
    chunkSize: 512 * 1024,
    debug: true,
    adapters: {
      storage: new InMemoryStorageAdapter(),
      fileSystem: fs,
      network: new MockNetwork(fs),
      archive: new MockArchive(fs),
    },
  };
}
