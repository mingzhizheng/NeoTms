import { Injectable, Logger } from '@nestjs/common';

interface CacheEntry {
  token: string;
  expiresAt: number;
  inFlight?: Promise<string>;
}

export interface TokenLoadResult {
  token: string;
  expiresInSeconds: number;
}

/**
 * Shared OAuth2 token cache for carrier adapters.
 * - Returns cached token when still valid (with configurable skew).
 * - Deduplicates concurrent in-flight refreshes per key.
 * - Drops the cache entry if the loader rejects.
 */
@Injectable()
export class OAuth2TokenCache {
  private readonly logger = new Logger(OAuth2TokenCache.name);
  private readonly cache = new Map<string, CacheEntry>();
  private readonly defaultSkewMs = 60_000;

  async getOrLoad(
    key: string,
    loader: () => Promise<TokenLoadResult>,
    skewMs: number = this.defaultSkewMs,
  ): Promise<string> {
    const now = Date.now();
    const existing = this.cache.get(key);

    if (existing && !existing.inFlight && existing.expiresAt - now > skewMs) {
      return existing.token;
    }

    if (existing?.inFlight) {
      return existing.inFlight;
    }

    const promise = this.refresh(key, loader);

    this.cache.set(key, {
      token: existing?.token ?? '',
      expiresAt: existing?.expiresAt ?? 0,
      inFlight: promise,
    });

    return promise;
  }

  private async refresh(
    key: string,
    loader: () => Promise<TokenLoadResult>,
  ): Promise<string> {
    try {
      const { token, expiresInSeconds } = await loader();
      const expiresAt = Date.now() + expiresInSeconds * 1000;
      this.cache.set(key, { token, expiresAt });
      return token;
    } catch (err) {
      this.cache.delete(key);
      this.logger.warn(
        `OAuth2 token refresh failed for key=${key}: ${err instanceof Error ? err.message : String(err)}`,
      );
      throw err;
    }
  }

  invalidate(key: string): void {
    this.cache.delete(key);
  }

  clear(): void {
    this.cache.clear();
  }
}
