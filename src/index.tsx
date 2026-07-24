/**
 * Orthodrome — offline vector-map management for React Native + MapLibre GL.
 *
 * Headless core (download → unpack → style) with optional React hooks and a
 * MapLibre view wrapper. See IMPLEMENTATION_PLAN.md and README for details.
 */

// --- Core facade ------------------------------------------------------------
export { Orthodrome, createOrthodrome } from './Orthodrome';

// --- Public types -----------------------------------------------------------
export type {
  RegionStatus,
  RegionDescriptor,
  RegionState,
  RegionProgressEvent,
  OrthodromeEvents,
  OrthodromeEventName,
} from './types';

export type {
  OrthodromeConfig,
  StyleConfig,
  ResolvedConfig,
  ResolvedStyleConfig,
} from './config/OrthodromeConfig';

// --- Adapters (interfaces + built-ins) --------------------------------------
export type {
  StorageAdapter,
  FileSystemAdapter,
  NetworkAdapter,
  ArchiveAdapter,
  AdapterOverrides,
  ResolvedAdapters,
} from './storage/adapters';
export { InMemoryStorageAdapter } from './storage/InMemoryStorageAdapter';
export { MMKVStorageAdapter } from './storage/MMKVStorageAdapter';
export { DefaultFileSystemAdapter } from './storage/defaultFileSystem';
export { DefaultNetworkAdapter } from './storage/defaultNetwork';
export { RNFSNetworkAdapter } from './storage/rnfsNetwork';
export { DefaultArchiveAdapter } from './storage/defaultArchive';

// --- Advanced building blocks (for custom orchestration) --------------------
export { DownloadQueue } from './queue/DownloadQueue';
export { ProgressStore } from './progress/ProgressStore';

// --- Logging ----------------------------------------------------------------
export { createLogger } from './logger';
export type { Logger, LogLevel, LogSink } from './logger';

// --- React layer ------------------------------------------------------------
export { OrthodromeProvider } from './react/OrthodromeProvider';
export type { OrthodromeProviderProps } from './react/OrthodromeProvider';
export { OrthodromeContext } from './react/context';
export { useOrthodrome } from './react/useOrthodrome';
export type { UseOrthodromeResult } from './react/useOrthodrome';
export { useRegion } from './react/useRegion';

// --- UI (v1 stub) -----------------------------------------------------------
export { OfflineMapView } from './ui/OfflineMapView';
export type {
  OfflineMapViewProps,
  OfflineMapMarker,
} from './ui/OfflineMapView';
