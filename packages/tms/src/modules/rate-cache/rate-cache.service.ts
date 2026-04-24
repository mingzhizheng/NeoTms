import { Injectable, Logger } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import * as crypto from 'crypto';
import { LessThan, Repository } from 'typeorm';
import type { CarrierCode } from '../accounts/entities/carrier-account.entity';
import type { AddressDto } from '../shipments/dto/address.dto';
import type { ParcelDto } from '../shipments/dto/parcel.dto';
import { CachedRateQuote, RateCache } from './entities/rate-cache.entity';

export interface RateCacheKeyInput {
  carrierAccountId: string;
  parcel: ParcelDto;
  fromAddress: AddressDto;
  toAddress: AddressDto;
}

export interface CacheHit {
  rates: CachedRateQuote[];
  cachedAt: Date;
  ttlRemainingMs: number;
}

const DEFAULT_TTL_MS = 15 * 60 * 1_000; // 15 minutes

@Injectable()
export class RateCacheService {
  private readonly logger = new Logger(RateCacheService.name);

  constructor(
    @InjectRepository(RateCache)
    private readonly repo: Repository<RateCache>,
  ) {}

  /**
   * Deterministically hash the request shape. Sort object keys so that
   * trivially different JSON orderings produce the same hash.
   */
  buildKey(input: RateCacheKeyInput): string {
    const normalized = {
      accountId: input.carrierAccountId,
      parcel: {
        weightLb: this.round(input.parcel.weightLb, 2),
        lengthIn: this.round(input.parcel.lengthIn, 2),
        widthIn: this.round(input.parcel.widthIn, 2),
        heightIn: this.round(input.parcel.heightIn, 2),
      },
      from: {
        postalCode: (input.fromAddress.postalCode ?? '').trim().toUpperCase(),
        country: (input.fromAddress.country ?? '').trim().toUpperCase(),
      },
      to: {
        postalCode: (input.toAddress.postalCode ?? '').trim().toUpperCase(),
        country: (input.toAddress.country ?? '').trim().toUpperCase(),
      },
    };
    return crypto
      .createHash('sha256')
      .update(JSON.stringify(normalized), 'utf8')
      .digest('hex');
  }

  private round(n: number, decimals: number): number {
    const m = 10 ** decimals;
    return Math.round(n * m) / m;
  }

  async get(key: string): Promise<CacheHit | null> {
    const row = await this.repo.findOne({ where: { cacheKey: key } });
    if (!row) return null;
    const now = Date.now();
    if (row.expiresAt.getTime() <= now) {
      // lazy delete
      await this.repo.delete({ cacheKey: key }).catch(() => undefined);
      return null;
    }
    // Fire-and-forget hit counter update.
    this.repo
      .createQueryBuilder()
      .update(RateCache)
      .set({
        hitCount: () => 'hit_count + 1',
        lastHitAt: new Date(),
      })
      .where('cache_key = :key', { key })
      .execute()
      .catch((err) => this.logger.warn(`hit counter update failed: ${err?.message ?? err}`));

    return {
      rates: row.ratesPayload,
      cachedAt: row.createdAt,
      ttlRemainingMs: row.expiresAt.getTime() - now,
    };
  }

  async set(
    key: string,
    carrier: CarrierCode,
    carrierAccountId: string,
    rates: CachedRateQuote[],
    ttlMs: number = DEFAULT_TTL_MS,
  ): Promise<void> {
    if (rates.length === 0) return; // don't cache empty (likely an error condition)
    const expiresAt = new Date(Date.now() + ttlMs);
    await this.repo.upsert(
      {
        cacheKey: key,
        carrier,
        carrierAccountId,
        ratesPayload: rates,
        rateCount: rates.length,
        expiresAt,
        hitCount: 0,
        lastHitAt: null,
      },
      ['cacheKey'],
    );
  }

  /**
   * Invalidate every cache entry tied to a specific carrier account, e.g.
   * when its credentials are rotated or its `is_active` flag flipped.
   */
  async invalidateByAccount(carrierAccountId: string): Promise<number> {
    const result = await this.repo.delete({ carrierAccountId });
    return result.affected ?? 0;
  }

  /**
   * Drop expired rows. Safe to call periodically (hourly cron) or on-demand;
   * the lazy-delete in get() covers the common case.
   */
  async prune(): Promise<number> {
    const result = await this.repo.delete({ expiresAt: LessThan(new Date()) });
    return result.affected ?? 0;
  }

  /**
   * Stats for observability / admin UI.
   */
  async stats(): Promise<{
    totalEntries: number;
    activeEntries: number;
    totalHits: number;
  }> {
    const now = new Date();
    const [total, active, hits] = await Promise.all([
      this.repo.count(),
      this.repo.count({ where: {} }).then(async () =>
        (
          await this.repo
            .createQueryBuilder('rc')
            .where('rc.expires_at > :now', { now })
            .getCount()
        ),
      ),
      this.repo
        .createQueryBuilder('rc')
        .select('COALESCE(SUM(rc.hit_count), 0)', 'sum')
        .getRawOne<{ sum: string }>()
        .then((r) => Number(r?.sum ?? 0)),
    ]);
    return { totalEntries: total, activeEntries: active, totalHits: hits };
  }
}
