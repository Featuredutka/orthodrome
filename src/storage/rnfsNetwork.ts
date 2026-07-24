import type { NetworkAdapter } from './adapters';
import type { Logger } from '../logger';

interface RNFSLike {
  downloadFile(options: {
    fromUrl: string;
    toFile: string;
    headers?: Record<string, string>;
    connectionTimeout?: number;
    readTimeout?: number;
  }): {
    jobId: number;
    promise: Promise<{ statusCode: number; bytesWritten: number }>;
  };
}

/** Minimal fetch shape for HEAD requests. */
type FetchLike = (
  url: string,
  init: { method: string; headers?: Record<string, string> }
) => Promise<{ status: number; headers: { get(name: string): string | null } }>;

/**
 * Alternative {@link NetworkAdapter} backed by `react-native-fs` instead of
 * `react-native-blob-util`.
 *
 * RNFS's `downloadFile` is generally more robust than blob-util for large
 * streamed downloads on Android (fewer "Download interrupted." failures),
 * making this a good drop-in when the default network adapter is flaky:
 *
 * ```ts
 * import { RNFSNetworkAdapter } from 'orthodrome';
 * new Orthodrome({ ..., adapters: { network: new RNFSNetworkAdapter() } });
 * ```
 *
 * HEAD (for the total size) still uses the runtime `fetch`, exactly like the
 * default adapter.
 */
export class RNFSNetworkAdapter implements NetworkAdapter {
  private readonly rnfs: RNFSLike;

  constructor(
    private readonly logger?: Logger,
    private readonly timeoutMs: number = 30000
  ) {
    try {
      // @ts-ignore optional peer dependency, resolved by Metro at bundle time
      this.rnfs = require('react-native-fs') as RNFSLike;
    } catch {
      throw new Error(
        '[orthodrome] "react-native-fs" is required for RNFSNetworkAdapter. ' +
          'Install it, or use a different NetworkAdapter.'
      );
    }
  }

  async headContentLength(
    url: string,
    headers: Record<string, string> = {}
  ): Promise<number | null> {
    const fetchFn = (globalThis as { fetch?: FetchLike }).fetch;
    if (!fetchFn) {
      this.logger?.warn('network(rnfs): no global fetch for HEAD', { url });
      return null;
    }
    try {
      this.logger?.debug('network(rnfs): HEAD', { url });
      const res = await fetchFn(url, { method: 'HEAD', headers });
      const len = res.headers.get('content-length');
      const parsed = len ? parseInt(len, 10) : NaN;
      if (!Number.isFinite(parsed)) {
        this.logger?.warn('network(rnfs): HEAD without content-length', {
          url,
          status: res.status,
        });
        return null;
      }
      this.logger?.debug('network(rnfs): HEAD ok', { url, size: parsed });
      return parsed;
    } catch (error) {
      this.logger?.error('network(rnfs): HEAD threw', {
        url,
        error: error instanceof Error ? error.message : String(error),
      });
      return null;
    }
  }

  async downloadRange(
    url: string,
    toPath: string,
    start: number,
    end: number,
    headers: Record<string, string> = {}
  ): Promise<void> {
    this.logger?.debug('network(rnfs): GET range', { url, start, end });
    const { promise } = this.rnfs.downloadFile({
      fromUrl: url,
      toFile: toPath,
      headers: { ...headers, Range: `bytes=${start}-${end}` },
      connectionTimeout: this.timeoutMs,
      readTimeout: this.timeoutMs,
    });
    const res = await promise;
    if (res.statusCode < 200 || res.statusCode >= 300) {
      this.logger?.error('network(rnfs): range request failed', {
        url,
        status: res.statusCode,
      });
      throw new Error(
        `[orthodrome] Range request failed with HTTP ${res.statusCode}`
      );
    }
    if (res.statusCode === 200) {
      this.logger?.warn(
        'network(rnfs): server ignored Range (HTTP 200, expected 206)',
        { url }
      );
    }
    this.logger?.debug('network(rnfs): range ok', {
      url,
      status: res.statusCode,
    });
  }
}
