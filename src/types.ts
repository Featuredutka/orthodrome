/**
 * Public shared types for Orthodrome.
 *
 * Orthodrome manages offline vector maps for React Native + MapLibre GL:
 * it downloads pre-tiled archives, unpacks them to local storage, wires them
 * into a MapLibre style, and reports progress — all framework-agnostic.
 */

/** Lifecycle status of a single region. */
export type RegionStatus =
  | 'idle' // never downloaded
  | 'queued' // waiting in the download queue
  | 'downloading' // archive is being fetched
  | 'verifying' // integrity check before unpacking
  | 'unpacking' // archive is being extracted + wired into the style
  | 'ready' // available offline
  | 'paused' // download paused by the consumer
  | 'error'; // last attempt failed

/**
 * A downloadable region. Provided by the consumer via config (local source).
 * A remote manifest can populate the same shape later.
 */
export interface RegionDescriptor {
  /** Stable identifier, also used as the on-disk folder and style source name. */
  id: string;
  /** Optional country/flag code for UI. */
  country?: string;
  /** Optional advertised size in MB for UI. */
  sizeMb?: number;
  /**
   * Optional explicit archive URL. When omitted the URL is built from
   * `serverBaseUrl` + `archivePath(id)`.
   */
  url?: string;
}

/** Durable, observable state of a single region. */
export interface RegionState {
  id: string;
  status: RegionStatus;
  /** 0..1 download progress. */
  downloadProgress: number;
  /** 0..1 unpack progress. */
  unpackProgress: number;
  /** Last error message, if `status === 'error'`. */
  error?: string;
  /** Epoch millis of the last state change. */
  updatedAt: number;
}

/** Payload shared by progress-related events. */
export interface RegionProgressEvent {
  region: string;
  status: RegionStatus;
  downloadProgress: number;
  unpackProgress: number;
}

/** Strongly-typed event map emitted by the engine. */
export interface OrthodromeEvents {
  /** Fired whenever a region's queue membership changes. */
  'queue:changed': { queue: string[] };
  /** Fired (throttled) as download/unpack progresses. */
  'region:progress': RegionProgressEvent;
  /** Region reached `ready`. */
  'region:ready': { region: string };
  /** Region was removed / deleted from disk. */
  'region:removed': { region: string };
  /** A recoverable or terminal error for a region (or global when region is null). */
  'error': { region: string | null; error: Error };
}

export type OrthodromeEventName = keyof OrthodromeEvents;
