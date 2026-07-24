import type { ResolvedConfig } from '../config/OrthodromeConfig';
import type { OrthodromeEmitter } from '../events/EventEmitter';
import type { DownloadQueue } from '../queue/DownloadQueue';
import type { ProgressStore } from '../progress/ProgressStore';
import type { RegionState, RegionStatus } from '../types';
import type { Logger } from '../logger';
import { Downloader } from './Downloader';
import { Unpacker } from './Unpacker';
import { StyleManager } from './StyleManager';

type StopReason = 'pause' | 'remove';

/**
 * Orchestrates the offline-map pipeline.
 *
 * Drains the download queue one region at a time — download → unpack → style
 * injection → ready — while translating internal progress into throttled,
 * strongly-typed events and durable {@link ProgressStore} updates. Owns
 * cooperative pause/cancel and cleanup. UI-agnostic: it never imports React or
 * any state library.
 */
export class MapProcessor {
  private readonly downloader: Downloader;
  private readonly unpacker: Unpacker;
  private readonly styleManager: StyleManager;
  private readonly log: Logger;

  private running = false;
  private activeRegion: string | null = null;
  private readonly stopReasons = new Map<string, StopReason>();

  // Progress-emission throttling, per region.
  private readonly lastEmitAt = new Map<string, number>();
  private readonly lastPercent = new Map<string, number>();

  constructor(
    private readonly config: ResolvedConfig,
    private readonly queue: DownloadQueue,
    private readonly progress: ProgressStore,
    private readonly emitter: OrthodromeEmitter
  ) {
    const { network, fileSystem, archive } = config.adapters;
    this.log = config.logger;
    this.downloader = new Downloader({
      network,
      fileSystem,
      chunkSize: config.chunkSize,
      maxRetries: config.maxRetries,
      logger: this.log,
    });
    this.unpacker = new Unpacker(config, archive, fileSystem, this.log);
    this.styleManager = new StyleManager(config, fileSystem, this.log);
  }

  /** Add a region to the queue and start processing. Idempotent. */
  enqueue(regionId: string): void {
    const current = this.progress.get(regionId);
    if (current.status === 'ready') {
      return;
    }
    this.stopReasons.delete(regionId);
    const added = this.queue.enqueue(regionId);
    if (added) {
      this.setStatus(regionId, 'queued');
    }
    this.log.info('queue: enqueued', {
      region: regionId,
      queued: added,
      queue: this.queue.toArray(),
    });
    this.start().catch(() => undefined);
  }

  /** Pause a region. Keeps partial data so `enqueue` later resumes it. */
  async pause(regionId: string): Promise<void> {
    await this.requestStop(regionId, 'pause');
  }

  /** Resume a paused region. */
  resume(regionId: string): void {
    this.enqueue(regionId);
  }

  /**
   * Remove a region: cancels any in-flight work, deletes downloaded data, and
   * strips it from the style.
   */
  async remove(regionId: string): Promise<void> {
    const state = this.progress.get(regionId);
    const isActiveOrQueued =
      regionId === this.activeRegion || this.queue.has(regionId);

    if (isActiveOrQueued) {
      await this.requestStop(regionId, 'remove');
      return;
    }

    // Not in flight (ready or idle) — clean up directly.
    if (state.status === 'idle' && state.downloadProgress === 0) {
      return;
    }
    await this.cleanupRegion(regionId);
  }

  getRegionState(regionId: string): RegionState {
    return this.progress.get(regionId);
  }

  allRegionStates(): RegionState[] {
    return this.progress.all();
  }

  getQueue(): string[] {
    return this.queue.toArray();
  }

  private async requestStop(
    regionId: string,
    reason: StopReason
  ): Promise<void> {
    this.stopReasons.set(regionId, reason);

    if (regionId === this.activeRegion) {
      // The drain loop observes the stop flag between chunks and finalizes.
      return;
    }

    // Queued but not active: handle immediately.
    this.queue.remove(regionId);
    this.stopReasons.delete(regionId);
    if (reason === 'remove') {
      await this.cleanupRegion(regionId);
    } else {
      this.setStatus(regionId, 'paused');
    }
  }

  /** Resume any queue entries rehydrated from storage after a restart. */
  resumePending(): void {
    if (this.queue.length > 0) {
      this.start().catch(() => undefined);
    }
  }

  /** Begin draining the queue if not already running. */
  private async start(): Promise<void> {
    if (this.running) {
      return;
    }
    this.running = true;
    try {
      while (this.queue.length > 0) {
        const regionId = this.queue.head();
        if (regionId === undefined) {
          break;
        }
        await this.processRegion(regionId);
      }
    } finally {
      this.running = false;
      this.activeRegion = null;
    }
  }

  private async processRegion(regionId: string): Promise<void> {
    // Honor a stop requested before we started this region.
    if (this.stopReasons.has(regionId)) {
      await this.finalizeStop(regionId);
      return;
    }

    this.activeRegion = regionId;
    try {
      this.log.info('region: processing', { region: regionId });
      this.setStatus(regionId, 'downloading');

      const outcome = await this.downloader.download(
        {
          url: this.config.archiveUrl(regionId),
          zipPath: this.config.zipPath(regionId),
          chunkPath: this.config.chunkPath(regionId),
        },
        {
          isCancelled: () => this.stopReasons.has(regionId),
          onProgress: (fraction) =>
            this.emitDownloadProgress(regionId, fraction),
        }
      );

      if (outcome === 'cancelled') {
        await this.finalizeStop(regionId);
        return;
      }

      this.progress.update(regionId, { downloadProgress: 1 });
      // Download done — remove from queue before the (also cancellable) unpack.
      this.queue.pop();

      this.setStatus(regionId, 'unpacking');
      await this.unpacker.unpack(regionId, {
        onProgress: (fraction) => this.emitUnpackProgress(regionId, fraction),
      });

      await this.styleManager.addRegion(regionId);

      this.progress.update(regionId, {
        status: 'ready',
        downloadProgress: 1,
        unpackProgress: 1,
        error: undefined,
      });
      this.clearThrottle(regionId);
      this.log.info('region: ready', { region: regionId });
      this.emitter.emit('region:ready', { region: regionId });
    } catch (error) {
      // Drop from the queue to avoid an infinite failure loop; surface it.
      this.queue.remove(regionId);
      const err = error instanceof Error ? error : new Error(String(error));
      this.log.error('region: failed', {
        region: regionId,
        error: err.message,
        stack: err.stack,
      });
      this.progress.update(regionId, { status: 'error', error: err.message });
      this.emitProgressEvent(regionId);
      this.emitter.emit('error', { region: regionId, error: err });
    } finally {
      if (this.activeRegion === regionId) {
        this.activeRegion = null;
      }
    }
  }

  /** Apply a pause/remove that was requested for the active region. */
  private async finalizeStop(regionId: string): Promise<void> {
    const reason = this.stopReasons.get(regionId) ?? 'pause';
    this.stopReasons.delete(regionId);
    this.queue.remove(regionId);
    this.clearThrottle(regionId);

    if (reason === 'remove') {
      await this.cleanupRegion(regionId);
    } else {
      this.setStatus(regionId, 'paused');
    }
  }

  /** Delete all on-disk data for a region and clear its state + style. */
  private async cleanupRegion(regionId: string): Promise<void> {
    const { fileSystem } = this.config.adapters;
    await Promise.allSettled([
      fileSystem.unlink(this.config.zipPath(regionId)),
      fileSystem.unlink(this.config.chunkPath(regionId)),
      fileSystem.unlink(this.config.regionDir(regionId)),
    ]);
    await this.styleManager.removeRegion(regionId).catch(() => undefined);
    this.progress.remove(regionId);
    this.clearThrottle(regionId);
    this.emitter.emit('region:removed', { region: regionId });
  }

  // --- progress plumbing ---------------------------------------------------

  private emitDownloadProgress(regionId: string, fraction: number): void {
    this.progress.update(regionId, { downloadProgress: clamp01(fraction) });
    this.maybeEmit(regionId, fraction, fraction >= 1);
  }

  private emitUnpackProgress(regionId: string, fraction: number): void {
    this.progress.update(regionId, { unpackProgress: clamp01(fraction) });
    this.maybeEmit(regionId, fraction, fraction >= 1);
  }

  /** Throttle progress events by time and by percent delta. */
  private maybeEmit(regionId: string, fraction: number, force: boolean): void {
    const now = Date.now();
    const percent = clamp01(fraction) * 100;
    const lastAt = this.lastEmitAt.get(regionId) ?? 0;
    const lastPct = this.lastPercent.get(regionId) ?? -Infinity;

    const timeOk = now - lastAt >= this.config.progressThrottleMs;
    const deltaOk = percent - lastPct >= this.config.progressDeltaPercent;

    if (force || timeOk || deltaOk) {
      this.lastEmitAt.set(regionId, now);
      this.lastPercent.set(regionId, percent);
      this.emitProgressEvent(regionId);
    }
  }

  private emitProgressEvent(regionId: string): void {
    const state = this.progress.get(regionId);
    this.emitter.emit('region:progress', {
      region: regionId,
      status: state.status,
      downloadProgress: state.downloadProgress,
      unpackProgress: state.unpackProgress,
    });
  }

  private clearThrottle(regionId: string): void {
    this.lastEmitAt.delete(regionId);
    this.lastPercent.delete(regionId);
  }

  private setStatus(regionId: string, status: RegionStatus): void {
    this.progress.setStatus(regionId, status);
    this.emitProgressEvent(regionId);
  }
}

function clamp01(value: number): number {
  if (Number.isNaN(value)) {
    return 0;
  }
  return Math.max(0, Math.min(1, value));
}
