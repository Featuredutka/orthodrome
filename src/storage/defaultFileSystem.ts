import type { FileSystemAdapter } from './adapters';

/* Minimal structural types for the native modules we lazily require. */
interface RNFSLike {
  DocumentDirectoryPath: string;
  exists(path: string): Promise<boolean>;
  stat(path: string): Promise<{ size: number }>;
  writeFile(path: string, contents: string, encoding?: string): Promise<void>;
  mkdir(path: string): Promise<void>;
  moveFile(from: string, to: string): Promise<void>;
}
interface BlobUtilStream {
  write(data: string): Promise<void>;
  close(): Promise<void>;
}
interface BlobUtilLike {
  fs: {
    readFile(path: string, encoding: string): Promise<string>;
    writeFile(path: string, data: string, encoding: string): Promise<void>;
    writeStream(
      path: string,
      encoding: string,
      append: boolean
    ): Promise<BlobUtilStream>;
    exists(path: string): Promise<boolean>;
    unlink(path: string): Promise<void>;
  };
}

/**
 * Default {@link FileSystemAdapter} for React Native, backed by
 * `react-native-fs` and `react-native-blob-util` (peer dependencies).
 *
 * Ports the proven chunk-append strategy from the original app: the first
 * chunk of a fresh file is written directly; subsequent chunks stream-append,
 * enabling resumable downloads with bounded memory.
 */
export class DefaultFileSystemAdapter implements FileSystemAdapter {
  private readonly rnfs: RNFSLike;
  private readonly blob: BlobUtilLike;
  private readonly rootDir: string;

  constructor(baseDir?: string) {
    try {
      // @ts-ignore optional peer dependency, resolved by Metro at bundle time
      this.rnfs = require('react-native-fs') as RNFSLike;
      // @ts-ignore optional peer dependency, resolved by Metro at bundle time
      this.blob = require('react-native-blob-util').default as BlobUtilLike;
    } catch {
      throw new Error(
        '[orthodrome] "react-native-fs" and "react-native-blob-util" are ' +
          'required for the default filesystem adapter. Install them, or ' +
          'inject a custom FileSystemAdapter via config.'
      );
    }
    this.rootDir = baseDir ?? this.rnfs.DocumentDirectoryPath;
  }

  baseDir(): string {
    return this.rootDir;
  }

  exists(path: string): Promise<boolean> {
    return this.rnfs.exists(path);
  }

  async size(path: string): Promise<number> {
    try {
      const info = await this.rnfs.stat(path);
      return info.size;
    } catch {
      return 0;
    }
  }

  readFile(path: string, encoding: string = 'utf8'): Promise<string> {
    return this.blob.fs.readFile(path, encoding);
  }

  writeFile(
    path: string,
    data: string,
    encoding: string = 'utf8'
  ): Promise<void> {
    return this.rnfs.writeFile(path, data, encoding);
  }

  async unlink(path: string): Promise<void> {
    if (await this.blob.fs.exists(path)) {
      await this.blob.fs.unlink(path);
    }
  }

  mkdir(path: string): Promise<void> {
    return this.rnfs.mkdir(path);
  }

  async moveFile(from: string, to: string): Promise<void> {
    // RNFS.moveFile fails if the destination exists; remove it first.
    if (await this.rnfs.exists(to)) {
      await this.unlink(to);
    }
    await this.rnfs.moveFile(from, to);
  }

  async appendFrom(
    chunkPath: string,
    targetPath: string,
    targetExists: boolean
  ): Promise<void> {
    const chunkData = await this.blob.fs.readFile(chunkPath, 'base64');
    if (!targetExists) {
      await this.blob.fs.writeFile(targetPath, chunkData, 'base64');
    } else {
      const stream = await this.blob.fs.writeStream(targetPath, 'base64', true);
      await stream.write(chunkData);
      await stream.close();
    }
    await this.blob.fs.unlink(chunkPath);
  }
}
