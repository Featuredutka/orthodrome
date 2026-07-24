/**
 * Adapter interfaces.
 *
 * Every side-effecting concern (key-value state, filesystem, network, archive
 * extraction) sits behind one of these interfaces. Defaults ship for React
 * Native, but consumers may inject their own — which also makes the whole core
 * unit-testable off-device with in-memory fakes.
 */

/** Synchronous key-value store for durable state (queue, progress). */
export interface StorageAdapter {
  getString(key: string): string | undefined;
  set(key: string, value: string): void;
  delete(key: string): void;
}

/** Filesystem primitives used by the engine. */
export interface FileSystemAdapter {
  exists(path: string): Promise<boolean>;
  /** Byte size of a file, or 0 when it does not exist. */
  size(path: string): Promise<number>;
  readFile(path: string, encoding?: string): Promise<string>;
  writeFile(path: string, data: string, encoding?: string): Promise<void>;
  unlink(path: string): Promise<void>;
  mkdir(path: string): Promise<void>;
  /** Optional atomic move/rename. When present it enables crash-safe writes. */
  moveFile?(from: string, to: string): Promise<void>;
  /**
   * Append the contents of `chunkPath` to `targetPath` (creating it if needed),
   * then delete the chunk file. Used for resumable chunked downloads.
   */
  appendFrom(
    chunkPath: string,
    targetPath: string,
    targetExists: boolean
  ): Promise<void>;
  /** Absolute base directory for map data (e.g. app documents dir). */
  baseDir(): string;
}

/** HTTP primitives used by the downloader. */
export interface NetworkAdapter {
  /** Returns Content-Length for `url`, or null when unavailable. */
  headContentLength(
    url: string,
    headers?: Record<string, string>
  ): Promise<number | null>;
  /**
   * Download the byte range [start, end] of `url` into `toPath`
   * (overwriting any previous chunk file).
   */
  downloadRange(
    url: string,
    toPath: string,
    start: number,
    end: number,
    headers?: Record<string, string>
  ): Promise<void>;
}

/** Archive extraction (zip → files). */
export interface ArchiveAdapter {
  /**
   * Extract `source` into `targetDir`. `onProgress` receives 0..1.
   * Resolves when extraction is complete.
   */
  unzip(
    source: string,
    targetDir: string,
    onProgress?: (progress: number) => void
  ): Promise<void>;
}

/** Bundle of adapters resolved for an Orthodrome instance. */
export interface ResolvedAdapters {
  storage: StorageAdapter;
  fileSystem: FileSystemAdapter;
  network: NetworkAdapter;
  archive: ArchiveAdapter;
}

/** Optional adapter overrides accepted in config. */
export interface AdapterOverrides {
  storage?: StorageAdapter;
  fileSystem?: FileSystemAdapter;
  network?: NetworkAdapter;
  archive?: ArchiveAdapter;
}
