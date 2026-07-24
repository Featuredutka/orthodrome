import type { RegionDescriptor } from '../types';
import type { AdapterOverrides, ResolvedAdapters } from '../storage/adapters';
import { InMemoryStorageAdapter } from '../storage/InMemoryStorageAdapter';
import type { Logger, LogSink } from '../logger';
import { createLogger } from '../logger';

/**
 * Style-injection configuration. Kept faithful to the original app: a base
 * MapLibre style plus a per-region layer template whose placeholders are
 * replaced with the region id and a layer key, and a vector source pointing at
 * the region's local tile metadata.
 *
 * Entirely optional — omit it and Orthodrome will download and unpack maps but
 * leave style composition to you.
 */
export interface StyleConfig {
  /** Working style filename written under `baseDir` (default `style.json`). */
  fileName?: string;
  /** Base style object, used to seed the working style on first write. */
  template?: unknown;
  /** Per-region layer array template containing placeholders. */
  layerTemplate?: unknown;
  /** Placeholder replaced by the region id (default `TEMPLATE_REGION`). */
  regionPlaceholder?: string;
  /** Placeholder replaced by the region's layer key (default `LAYER_ID`). */
  layerIdPlaceholder?: string;
  /** Region id → layer key used for the `layerIdPlaceholder`. */
  layerKeys?: Record<string, string | number>;
  /** Tile metadata filename within a region folder (default `metadata.json`). */
  metadataFile?: string;
  /** Local tile path pattern within a region folder (default `{z}/{x}/{y}.pbf`). */
  tilePattern?: string;
}

/** Public configuration accepted by {@link Orthodrome}. */
export interface OrthodromeConfig {
  /** Base URL of the map archive server, e.g. `https://cdn.example.com/maps/`. */
  serverBaseUrl: string;
  /**
   * Builds the archive path (appended to `serverBaseUrl`) for a region.
   * Defaults to `${id}/rlp.zip`.
   */
  archivePath?: (regionId: string) => string;
  /** Absolute base directory for map data. Defaults to the app documents dir. */
  baseDir?: string;
  /** Static list of downloadable regions (a remote manifest can populate later). */
  regions?: RegionDescriptor[];
  /** Chunk size in bytes for resumable downloads (default 2 MiB). */
  chunkSize?: number;
  /** Max retry attempts per chunk before surfacing an error (default 5). */
  maxRetries?: number;
  /** Per-request network timeout in ms for the default adapters (default 30000). */
  requestTimeoutMs?: number;
  /** Minimum interval between progress emissions in ms (default 500). */
  progressThrottleMs?: number;
  /** Minimum progress delta (percent) between emissions (default 3). */
  progressDeltaPercent?: number;
  /** Reserved: verify a checksum before unpacking (size check is always on). */
  verifyChecksum?: boolean;
  /** MMKV instance id for the default storage adapter (default `orthodrome`). */
  storageId?: string;
  /** Inject custom adapters (storage/filesystem/network/archive). */
  adapters?: AdapterOverrides;
  /** Optional style-injection configuration. */
  style?: StyleConfig;
  /** Enable verbose console logging of the whole pipeline. Default false. */
  debug?: boolean;
  /** Custom log sink. Implies logging is on regardless of `debug`. */
  logger?: LogSink;
}

/** Fully-resolved style config with defaults applied. */
export interface ResolvedStyleConfig {
  enabled: boolean;
  fileName: string;
  template: unknown;
  layerTemplate: unknown;
  regionPlaceholder: string;
  layerIdPlaceholder: string;
  layerKeys: Record<string, string | number>;
  metadataFile: string;
  tilePattern: string;
}

/**
 * Fully-resolved, internal configuration: defaults applied, adapters resolved,
 * and path helpers derived. This is what the engine actually consumes.
 */
export interface ResolvedConfig {
  serverBaseUrl: string;
  baseDir: string;
  regions: Map<string, RegionDescriptor>;
  chunkSize: number;
  maxRetries: number;
  progressThrottleMs: number;
  progressDeltaPercent: number;
  verifyChecksum: boolean;
  storageId: string;
  adapters: ResolvedAdapters;
  style: ResolvedStyleConfig;
  logger: Logger;

  /** Absolute archive URL for a region. */
  archiveUrl(regionId: string): string;
  /** Absolute path of the downloaded `.zip`. */
  zipPath(regionId: string): string;
  /** Absolute path of the temporary chunk file. */
  chunkPath(regionId: string): string;
  /** Absolute path of the extracted region directory. */
  regionDir(regionId: string): string;
  /** Absolute path of the working style file, or null when style is disabled. */
  stylePath(): string | null;
}

function ensureTrailingSlash(url: string): string {
  return url.endsWith('/') ? url : `${url}/`;
}

function validate(config: OrthodromeConfig): void {
  if (!config || typeof config !== 'object') {
    throw new Error('[orthodrome] A configuration object is required.');
  }
  if (
    typeof config.serverBaseUrl !== 'string' ||
    config.serverBaseUrl.length === 0
  ) {
    throw new Error(
      '[orthodrome] `serverBaseUrl` is required and must be a non-empty string.'
    );
  }
  if (config.chunkSize !== undefined && config.chunkSize <= 0) {
    throw new Error(
      '[orthodrome] `chunkSize` must be a positive number of bytes.'
    );
  }
  if (config.maxRetries !== undefined && config.maxRetries < 0) {
    throw new Error('[orthodrome] `maxRetries` must be >= 0.');
  }
  if (config.regions) {
    const seen = new Set<string>();
    for (const region of config.regions) {
      if (!region.id) {
        throw new Error(
          '[orthodrome] Every region must have a non-empty `id`.'
        );
      }
      if (seen.has(region.id)) {
        throw new Error(`[orthodrome] Duplicate region id: "${region.id}".`);
      }
      seen.add(region.id);
    }
  }
}

function resolveAdapters(
  config: OrthodromeConfig,
  logger: Logger
): ResolvedAdapters {
  const overrides = config.adapters ?? {};

  // Lazily construct native-backed defaults only when no override is supplied,
  // so consumers who inject adapters never touch the native peer deps.
  const storage =
    overrides.storage ??
    (() => {
      try {
        // Local import avoids evaluating the native module unless needed.
        // @ts-ignore `require` is provided by the React Native / Metro runtime
        const { MMKVStorageAdapter } =
          require('../storage/MMKVStorageAdapter') as typeof import('../storage/MMKVStorageAdapter');
        return new MMKVStorageAdapter(config.storageId ?? 'orthodrome');
      } catch {
        // Fall back to in-memory so non-RN environments (tests/web) still run.
        return new InMemoryStorageAdapter();
      }
    })();

  const fileSystem =
    overrides.fileSystem ??
    (() => {
      // @ts-ignore `require` is provided by the React Native / Metro runtime
      const { DefaultFileSystemAdapter } =
        require('../storage/defaultFileSystem') as typeof import('../storage/defaultFileSystem');
      return new DefaultFileSystemAdapter(config.baseDir);
    })();

  const network =
    overrides.network ??
    (() => {
      // @ts-ignore `require` is provided by the React Native / Metro runtime
      const { DefaultNetworkAdapter } =
        require('../storage/defaultNetwork') as typeof import('../storage/defaultNetwork');
      return new DefaultNetworkAdapter(logger, config.requestTimeoutMs);
    })();

  const archive =
    overrides.archive ??
    (() => {
      // @ts-ignore `require` is provided by the React Native / Metro runtime
      const { DefaultArchiveAdapter } =
        require('../storage/defaultArchive') as typeof import('../storage/defaultArchive');
      return new DefaultArchiveAdapter();
    })();

  return { storage, fileSystem, network, archive };
}

function resolveStyle(style: StyleConfig | undefined): ResolvedStyleConfig {
  const s = style ?? {};
  const enabled = Boolean(s.template && s.layerTemplate);
  return {
    enabled,
    fileName: s.fileName ?? 'style.json',
    template: s.template ?? null,
    layerTemplate: s.layerTemplate ?? null,
    regionPlaceholder: s.regionPlaceholder ?? 'TEMPLATE_REGION',
    layerIdPlaceholder: s.layerIdPlaceholder ?? 'LAYER_ID',
    layerKeys: s.layerKeys ?? {},
    metadataFile: s.metadataFile ?? 'metadata.json',
    tilePattern: s.tilePattern ?? '{z}/{x}/{y}.pbf',
  };
}

/** Apply defaults, validate, resolve adapters, and derive path helpers. */
export function resolveConfig(config: OrthodromeConfig): ResolvedConfig {
  validate(config);

  const logger = createLogger({
    enabled: config.debug === true || config.logger !== undefined,
    sink: config.logger,
  });
  const adapters = resolveAdapters(config, logger);
  const baseDir = config.baseDir ?? adapters.fileSystem.baseDir();
  const serverBaseUrl = ensureTrailingSlash(config.serverBaseUrl);
  const archivePath = config.archivePath ?? ((id: string) => `${id}/rlp.zip`);
  const style = resolveStyle(config.style);

  const regions = new Map<string, RegionDescriptor>();
  for (const region of config.regions ?? []) {
    regions.set(region.id, region);
  }

  return {
    serverBaseUrl,
    baseDir,
    regions,
    chunkSize: config.chunkSize ?? 2 * 1024 * 1024,
    maxRetries: config.maxRetries ?? 5,
    progressThrottleMs: config.progressThrottleMs ?? 500,
    progressDeltaPercent: config.progressDeltaPercent ?? 3,
    verifyChecksum: config.verifyChecksum ?? false,
    storageId: config.storageId ?? 'orthodrome',
    adapters,
    style,
    logger,

    archiveUrl(regionId: string): string {
      const region = regions.get(regionId);
      if (region?.url) {
        return region.url;
      }
      return serverBaseUrl + archivePath(regionId);
    },
    zipPath(regionId: string): string {
      return `${baseDir}/${regionId}.zip`;
    },
    chunkPath(regionId: string): string {
      return `${baseDir}/${regionId}_chunk`;
    },
    regionDir(regionId: string): string {
      return `${baseDir}/${regionId}`;
    },
    stylePath(): string | null {
      return style.enabled ? `${baseDir}/${style.fileName}` : null;
    },
  };
}
