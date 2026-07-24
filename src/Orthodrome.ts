import type { OrthodromeConfig } from './config/OrthodromeConfig';
import { resolveConfig } from './config/OrthodromeConfig';
import { OrthodromeEmitter } from './events/EventEmitter';
import { DownloadQueue } from './queue/DownloadQueue';
import { ProgressStore } from './progress/ProgressStore';
import { MapProcessor } from './engine/MapProcessor';
import type { OrthodromeEvents, RegionDescriptor, RegionState } from './types';

/**
 * The library's public facade.
 *
 * Wires together config, the persistent queue, the progress store, and the
 * processing engine, and exposes a small imperative API plus a typed event
 * stream. Headless by design — pair it with the optional React hooks, or drive
 * it directly from any environment.
 *
 * @example
 * ```ts
 * const maps = new Orthodrome({
 *   serverBaseUrl: 'https://cdn.example.com/maps/',
 *   regions: [{ id: 'germany', country: 'de', sizeMb: 100 }],
 * });
 * await maps.init();
 * maps.on('region:ready', ({ region }) => console.log(region, 'is offline'));
 * maps.enqueue('germany');
 * ```
 */
export class Orthodrome {
  private readonly emitter = new OrthodromeEmitter();
  private readonly config;
  private readonly queue: DownloadQueue;
  private readonly progress: ProgressStore;
  private readonly processor: MapProcessor;
  private initialized = false;

  constructor(config: OrthodromeConfig) {
    this.config = resolveConfig(config);
    this.queue = new DownloadQueue(this.config.adapters.storage, (queue) =>
      this.emitter.emit('queue:changed', { queue })
    );
    this.progress = new ProgressStore(this.config.adapters.storage);
    this.processor = new MapProcessor(
      this.config,
      this.queue,
      this.progress,
      this.emitter
    );
  }

  /**
   * Hydrate persisted queue + progress and resume any interrupted downloads.
   * Safe to call more than once.
   */
  async init(): Promise<void> {
    if (this.initialized) {
      return;
    }
    this.progress.hydrate();
    this.queue.hydrate();
    this.initialized = true;
    // Resume any pending downloads that survived a restart.
    this.processor.resumePending();
  }

  /** Queue a region for download (or resume a paused one). */
  enqueue(regionId: string): void {
    this.processor.enqueue(regionId);
  }

  /** Pause an in-flight or queued region, preserving partial progress. */
  pause(regionId: string): Promise<void> {
    return this.processor.pause(regionId);
  }

  /** Resume a previously paused region. */
  resume(regionId: string): void {
    this.processor.resume(regionId);
  }

  /** Cancel + delete a region's data and remove it from the style. */
  remove(regionId: string): Promise<void> {
    return this.processor.remove(regionId);
  }

  /** Current durable state for a single region. */
  getRegionState(regionId: string): RegionState {
    return this.processor.getRegionState(regionId);
  }

  /** Durable state for every region Orthodrome knows about. */
  getRegionStates(): RegionState[] {
    return this.processor.allRegionStates();
  }

  /** The configured (static) region catalog. */
  getRegions(): RegionDescriptor[] {
    return Array.from(this.config.regions.values());
  }

  /** Ordered ids currently in the download queue. */
  getQueue(): string[] {
    return this.processor.getQueue();
  }

  /**
   * `file://` URL of the composed MapLibre style, or null when style injection
   * is disabled. Feed this to `OfflineMapView` or your own `MapView`.
   */
  getStylePath(): string | null {
    const path = this.config.stylePath();
    return path ? `file://${path}` : null;
  }

  /** Subscribe to a typed event. Returns an unsubscribe function. */
  on<K extends keyof OrthodromeEvents>(
    event: K,
    listener: (payload: OrthodromeEvents[K]) => void
  ): () => void {
    return this.emitter.on(event, listener);
  }

  /** Subscribe once. */
  once<K extends keyof OrthodromeEvents>(
    event: K,
    listener: (payload: OrthodromeEvents[K]) => void
  ): () => void {
    return this.emitter.once(event, listener);
  }

  /** Unsubscribe a previously registered listener. */
  off<K extends keyof OrthodromeEvents>(
    event: K,
    listener: (payload: OrthodromeEvents[K]) => void
  ): void {
    this.emitter.off(event, listener);
  }

  /** Detach all listeners (call on teardown). */
  destroy(): void {
    this.emitter.removeAllListeners();
  }
}

/** Convenience factory mirroring `new Orthodrome(config)`. */
export function createOrthodrome(config: OrthodromeConfig): Orthodrome {
  return new Orthodrome(config);
}
