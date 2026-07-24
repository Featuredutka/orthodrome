import type { ArchiveAdapter } from './adapters';

interface ZipArchiveLike {
  unzip(source: string, target: string): Promise<string>;
  subscribe(cb: (event: { progress: number; filePath: string }) => void): {
    remove(): void;
  };
}

/**
 * Default {@link ArchiveAdapter} backed by `react-native-zip-archive`.
 * Emits extraction progress via the library's global subscription.
 */
export class DefaultArchiveAdapter implements ArchiveAdapter {
  private readonly zip: ZipArchiveLike;

  constructor() {
    try {
      // @ts-ignore optional peer dependency, resolved by Metro at bundle time
      this.zip = require('react-native-zip-archive') as ZipArchiveLike;
    } catch {
      throw new Error(
        '[orthodrome] "react-native-zip-archive" is required for the default ' +
          'archive adapter. Install it, or inject a custom ArchiveAdapter.'
      );
    }
  }

  async unzip(
    source: string,
    targetDir: string,
    onProgress?: (progress: number) => void
  ): Promise<void> {
    const subscription = onProgress
      ? this.zip.subscribe(({ progress }) => onProgress(progress))
      : null;
    try {
      await this.zip.unzip(source, targetDir);
    } finally {
      subscription?.remove();
    }
  }
}
