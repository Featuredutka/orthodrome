import type { NetworkAdapter } from './adapters';
import type { Logger } from '../logger';

interface BlobUtilConfigBuilder {
  fetch(
    method: string,
    url: string,
    headers?: Record<string, string>
  ): Promise<{ info(): { status: number }; path(): string }>;
}
interface BlobUtilLike {
  config(options: {
    path: string;
    overwrite?: boolean;
    timeout?: number;
  }): BlobUtilConfigBuilder;
}

/** Minimal fetch shape we rely on for HEAD requests. */
type FetchLike = (
  url: string,
  init: { method: string; headers?: Record<string, string> }
) => Promise<{
  status: number;
  headers: { get(name: string): string | null };
}>;

/**
 * Default {@link NetworkAdapter} backed by `react-native-blob-util`, which
 * streams responses to disk (no base64 round-trip through JS for the body).
 *
 * Uses `HEAD` for the total size and HTTP `Range` requests for resumable
 * chunked downloads.
 */
export class DefaultNetworkAdapter implements NetworkAdapter {
  private readonly blob: BlobUtilLike;

  constructor(
    private readonly logger?: Logger,
    private readonly timeoutMs: number = 30000
  ) {
    try {
      // @ts-ignore optional peer dependency, resolved by Metro at bundle time
      this.blob = require('react-native-blob-util').default as BlobUtilLike;
    } catch {
      throw new Error(
        '[orthodrome] "react-native-blob-util" is required for the default ' +
          'network adapter. Install it, or inject a custom NetworkAdapter.'
      );
    }
  }

  async headContentLength(
    url: string,
    headers: Record<string, string> = {}
  ): Promise<number | null> {
    // Use fetch with HEAD; blob-util lacks a dedicated HEAD helper, so we read
    // headers off a HEAD response. We route through the global fetch to avoid
    // writing a body file for a metadata-only request.
    const fetchFn = (globalThis as { fetch?: FetchLike }).fetch;
    if (!fetchFn) {
      this.logger?.warn('network: no global fetch available for HEAD', { url });
      return null;
    }
    try {
      this.logger?.debug('network: HEAD', { url });
      const res = await fetchFn(url, { method: 'HEAD', headers });
      const len = res.headers.get('content-length');
      const parsed = len ? parseInt(len, 10) : NaN;
      if (!Number.isFinite(parsed)) {
        this.logger?.warn('network: HEAD returned no usable content-length', {
          url,
          status: res.status,
          contentLength: len,
        });
        return null;
      }
      this.logger?.debug('network: HEAD ok', {
        url,
        status: res.status,
        size: parsed,
      });
      return parsed;
    } catch (error) {
      this.logger?.error('network: HEAD threw', {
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
    this.logger?.debug('network: GET range', { url, start, end });
    const res = await this.blob
      .config({ path: toPath, overwrite: true, timeout: this.timeoutMs })
      .fetch('GET', url, { ...headers, Range: `bytes=${start}-${end}` });
    const status = res.info().status;
    if (status < 200 || status >= 300) {
      this.logger?.error('network: range request failed', { url, status });
      throw new Error(`[orthodrome] Range request failed with HTTP ${status}`);
    }
    if (status === 200) {
      // Server ignored the Range header and returned the whole body — resumable
      // downloading will not work correctly against this server.
      this.logger?.warn(
        'network: server ignored Range (HTTP 200, expected 206) — server may not support byte ranges',
        { url }
      );
    }
    this.logger?.debug('network: range ok', { url, status });
  }
}
