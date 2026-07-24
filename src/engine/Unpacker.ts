import type { ResolvedConfig } from '../config/OrthodromeConfig';
import type { ArchiveAdapter, FileSystemAdapter } from '../storage/adapters';
import type { Logger } from '../logger';

interface TileMetadata {
  tiles?: string[];
  [key: string]: unknown;
}

export interface UnpackHooks {
  /** Reports 0..1 extraction progress. */
  onProgress(fraction: number): void;
}

/**
 * Extracts a downloaded archive to local storage and rewrites its tile
 * metadata to point at on-device `.pbf` tiles.
 *
 * Extraction is single-flight: concurrent calls are serialized so only one
 * (CPU/IO-heavy) unzip runs at a time, matching the original app's lock while
 * removing its manual callback queue.
 */
export class Unpacker {
  private tail: Promise<unknown> = Promise.resolve();

  constructor(
    private readonly config: ResolvedConfig,
    private readonly archive: ArchiveAdapter,
    private readonly fs: FileSystemAdapter,
    private readonly logger: Logger
  ) {}

  /** Serialize `unpack` so only one extraction runs at a time. */
  async unpack(regionId: string, hooks: UnpackHooks): Promise<void> {
    const run = this.tail.then(() => this.doUnpack(regionId, hooks));
    // Keep the chain alive even if this run rejects.
    this.tail = run.catch(() => undefined);
    return run;
  }

  private async doUnpack(regionId: string, hooks: UnpackHooks): Promise<void> {
    const zipPath = this.config.zipPath(regionId);
    this.logger.info('unpack: start', {
      region: regionId,
      zipPath,
      targetDir: this.config.baseDir,
    });
    // The archive contains a top-level `${regionId}/...` folder, so extract to
    // the base directory and let it create the region folder.
    await this.archive.unzip(zipPath, this.config.baseDir, (p) =>
      hooks.onProgress(p)
    );

    await this.rewriteMetadata(regionId);

    // The archive is no longer needed once extracted.
    await this.fs.unlink(zipPath).catch(() => undefined);
    this.logger.info('unpack: complete', { region: regionId });
    hooks.onProgress(1);
  }

  private async rewriteMetadata(regionId: string): Promise<void> {
    const regionDir = this.config.regionDir(regionId);
    const metadataPath = `${regionDir}/${this.config.style.metadataFile}`;

    if (!(await this.fs.exists(metadataPath))) {
      // Some archives ship without metadata; nothing to rewrite.
      this.logger.warn('unpack: no metadata file found after extraction', {
        metadataPath,
      });
      return;
    }

    const raw = await this.fs.readFile(metadataPath);
    const metadata = JSON.parse(raw) as TileMetadata;
    const localTiles = `file://${regionDir}/${this.config.style.tilePattern}`;
    metadata.tiles = [localTiles];
    await this.fs.writeFile(metadataPath, JSON.stringify(metadata));
  }
}
