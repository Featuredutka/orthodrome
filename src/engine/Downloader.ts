import type { FileSystemAdapter, NetworkAdapter } from '../storage/adapters';
import type { Logger } from '../logger';

export interface DownloaderDeps {
  network: NetworkAdapter;
  fileSystem: FileSystemAdapter;
  chunkSize: number;
  maxRetries: number;
  logger: Logger;
}

export interface DownloadTask {
  url: string;
  zipPath: string;
  chunkPath: string;
}

export interface DownloadHooks {
  /** Return true to abort the download cooperatively between chunks. */
  isCancelled(): boolean;
  /** Reports 0..1 download progress. */
  onProgress(fraction: number): void;
}

export type DownloadOutcome = 'completed' | 'cancelled';

const sleep = (ms: number): Promise<void> =>
  new Promise((resolve) => setTimeout(resolve, ms));

/**
 * Resumable, chunked file downloader.
 *
 * Downloads the archive in fixed-size HTTP `Range` requests, appending each
 * chunk to the on-disk `.zip`. Because progress lives on disk, an interrupted
 * download resumes from the exact byte offset on the next run. Each chunk is
 * retried with exponential backoff before the whole download surfaces an error.
 */
export class Downloader {
  constructor(private readonly deps: DownloaderDeps) {}

  async download(
    task: DownloadTask,
    hooks: DownloadHooks
  ): Promise<DownloadOutcome> {
    const { network, fileSystem, chunkSize, maxRetries, logger } = this.deps;

    logger.info('download: start', { url: task.url, zipPath: task.zipPath });

    const total = await network.headContentLength(task.url);
    if (total === null || total <= 0) {
      throw new Error(
        `[orthodrome] Could not determine archive size for ${task.url}`
      );
    }

    // Guard against a stale local file larger than the remote (server changed).
    let downloaded = await fileSystem.size(task.zipPath);
    if (downloaded > total) {
      logger.warn('download: local file larger than remote, discarding', {
        local: downloaded,
        total,
      });
      await fileSystem.unlink(task.zipPath);
      downloaded = 0;
    }
    logger.info('download: total size resolved', {
      total,
      resumeFrom: downloaded,
      chunkSize,
    });

    while (downloaded < total) {
      if (hooks.isCancelled()) {
        logger.info('download: cancelled', {
          url: task.url,
          at: downloaded,
          total,
        });
        return 'cancelled';
      }

      const start = downloaded;
      const end = Math.min(start + chunkSize - 1, total - 1);

      await this.fetchChunkWithRetry(task, start, end, maxRetries, hooks);

      const next = await fileSystem.size(task.zipPath);
      // Defend against a non-advancing write (would otherwise spin forever).
      if (next <= downloaded) {
        throw new Error(
          `[orthodrome] Download stalled at ${downloaded}/${total} bytes for ${task.url}`
        );
      }
      downloaded = next;
      logger.debug('download: progress', {
        downloaded,
        total,
        percent: Math.round((downloaded / total) * 100),
      });
      hooks.onProgress(downloaded / total);
    }

    // Final integrity check on size.
    const finalSize = await fileSystem.size(task.zipPath);
    if (finalSize !== total) {
      throw new Error(
        `[orthodrome] Size mismatch after download: got ${finalSize}, expected ${total}`
      );
    }
    logger.info('download: complete', { url: task.url, bytes: finalSize });
    hooks.onProgress(1);
    return 'completed';
  }

  private async fetchChunkWithRetry(
    task: DownloadTask,
    start: number,
    end: number,
    maxRetries: number,
    hooks: DownloadHooks
  ): Promise<void> {
    const { network, fileSystem } = this.deps;
    let attempt = 0;

    for (;;) {
      if (hooks.isCancelled()) {
        return;
      }
      try {
        await network.downloadRange(task.url, task.chunkPath, start, end);
        console.log('Partial fetch success');
        await fileSystem.appendFrom(task.chunkPath, task.zipPath, start > 0);
        console.log('APPEND success');
        return;
      } catch (error) {
        console.log(error);
        // Best-effort cleanup of a partial chunk file before retrying.
        await fileSystem.unlink(task.chunkPath).catch(() => undefined);
        const message = error instanceof Error ? error.message : String(error);
        if (attempt >= maxRetries) {
          this.deps.logger.error('download: chunk failed, retries exhausted', {
            start,
            end,
            attempts: attempt + 1,
            error: message,
          });
          throw error instanceof Error ? error : new Error(String(error));
        }
        const backoff = Math.min(500 * 2 ** attempt, 15000);
        attempt += 1;
        this.deps.logger.warn('download: chunk error, retrying', {
          start,
          end,
          attempt,
          backoffMs: backoff,
          error: message,
        });
        await sleep(backoff);
      }
    }
  }
}
