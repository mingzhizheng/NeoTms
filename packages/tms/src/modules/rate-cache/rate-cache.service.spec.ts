import type { Repository } from 'typeorm';
import { RateCacheService } from './rate-cache.service';
import { CachedRateQuote, RateCache } from './entities/rate-cache.entity';

function mkAddr(postalCode = '94105', country = 'US') {
  return {
    name: 'x',
    street1: '1 a',
    city: 'c',
    state: 'CA',
    postalCode,
    country,
  };
}

function mkParcel(weightLb = 5) {
  return { weightLb, lengthIn: 10, widthIn: 8, heightIn: 6 };
}

function makeRepo() {
  const storage: RateCache[] = [];
  const repo = {
    findOne: jest.fn(async ({ where }: { where: Partial<RateCache> }) =>
      storage.find((r) =>
        Object.entries(where).every(
          ([k, v]) => (r as unknown as Record<string, unknown>)[k] === v,
        ),
      ) ?? null,
    ),
    upsert: jest.fn(async (row: Partial<RateCache>) => {
      const idx = storage.findIndex((r) => r.cacheKey === row.cacheKey);
      const merged = {
        createdAt: new Date(),
        ...row,
      } as RateCache;
      if (idx >= 0) storage[idx] = merged;
      else storage.push(merged);
      return { identifiers: [{ cacheKey: row.cacheKey }] };
    }),
    delete: jest.fn(async (criteria: { cacheKey?: string; carrierAccountId?: string; expiresAt?: unknown }) => {
      if (criteria.cacheKey) {
        const idx = storage.findIndex((r) => r.cacheKey === criteria.cacheKey);
        if (idx < 0) return { affected: 0 };
        storage.splice(idx, 1);
        return { affected: 1 };
      }
      if (criteria.carrierAccountId) {
        const before = storage.length;
        for (let i = storage.length - 1; i >= 0; i--) {
          if (storage[i].carrierAccountId === criteria.carrierAccountId) {
            storage.splice(i, 1);
          }
        }
        return { affected: before - storage.length };
      }
      return { affected: 0 };
    }),
    createQueryBuilder: jest.fn(() => {
      const qb = {
        update: () => qb,
        set: () => qb,
        where: () => qb,
        execute: async () => ({ affected: 0 }),
        select: () => qb,
        getRawOne: async () => ({ sum: '0' }),
        getCount: async () => storage.length,
      };
      return qb;
    }),
    count: jest.fn(async () => storage.length),
  };
  return { repo: repo as unknown as Repository<RateCache>, storage };
}

describe('RateCacheService', () => {
  it('buildKey is deterministic and ignores irrelevant address fields', () => {
    const { repo } = makeRepo();
    const svc = new RateCacheService(repo);
    const a = svc.buildKey({
      carrierAccountId: 'acct-1',
      parcel: mkParcel(),
      fromAddress: { ...mkAddr(), name: 'Alice', phone: '111' },
      toAddress: { ...mkAddr('10001', 'US'), name: 'Bob', phone: '222' },
    });
    const b = svc.buildKey({
      carrierAccountId: 'acct-1',
      parcel: mkParcel(),
      fromAddress: { ...mkAddr(), name: 'Carol', street1: 'whatever' },
      toAddress: { ...mkAddr('10001', 'US'), name: 'Dan' },
    });
    expect(a).toBe(b);
    expect(a).toHaveLength(64);
  });

  it('buildKey changes when parcel weight, postal code, or account differs', () => {
    const { repo } = makeRepo();
    const svc = new RateCacheService(repo);
    const base = {
      carrierAccountId: 'acct-1',
      parcel: mkParcel(),
      fromAddress: mkAddr(),
      toAddress: mkAddr('10001'),
    };
    const k = svc.buildKey(base);
    expect(svc.buildKey({ ...base, parcel: mkParcel(6) })).not.toBe(k);
    expect(
      svc.buildKey({ ...base, toAddress: mkAddr('10002') }),
    ).not.toBe(k);
    expect(svc.buildKey({ ...base, carrierAccountId: 'acct-2' })).not.toBe(k);
  });

  it('buildKey is case/whitespace-insensitive for postal code and country', () => {
    const { repo } = makeRepo();
    const svc = new RateCacheService(repo);
    const k1 = svc.buildKey({
      carrierAccountId: 'a',
      parcel: mkParcel(),
      fromAddress: mkAddr('94105', 'US'),
      toAddress: mkAddr('10001', 'US'),
    });
    const k2 = svc.buildKey({
      carrierAccountId: 'a',
      parcel: mkParcel(),
      fromAddress: mkAddr(' 94105 ', 'us'),
      toAddress: mkAddr('10001', ' US '),
    });
    expect(k1).toBe(k2);
  });

  it('set → get returns cached rates before expiry', async () => {
    const { repo } = makeRepo();
    const svc = new RateCacheService(repo);
    const key = 'k1';
    const payload: CachedRateQuote[] = [
      {
        carrier: 'fedex',
        carrierAccountId: 'a1',
        serviceCode: 'FEDEX_GROUND',
        rateAmount: '10.00',
        currency: 'USD',
      },
    ];
    await svc.set(key, 'fedex', 'a1', payload, 60_000);
    const hit = await svc.get(key);
    expect(hit).not.toBeNull();
    expect(hit!.rates).toEqual(payload);
    expect(hit!.ttlRemainingMs).toBeGreaterThan(0);
  });

  it('get returns null for unknown key', async () => {
    const { repo } = makeRepo();
    const svc = new RateCacheService(repo);
    expect(await svc.get('missing')).toBeNull();
  });

  it('get returns null for expired row and lazy-deletes it', async () => {
    const { repo, storage } = makeRepo();
    const svc = new RateCacheService(repo);
    // seed directly with an already-expired row
    storage.push({
      cacheKey: 'expired',
      carrier: 'fedex',
      carrierAccountId: 'a1',
      ratesPayload: [],
      rateCount: 0,
      expiresAt: new Date(Date.now() - 1_000),
      createdAt: new Date(Date.now() - 60_000),
      hitCount: 0,
      lastHitAt: null,
    });
    expect(await svc.get('expired')).toBeNull();
    // lazy-delete should have removed it
    expect(storage.find((r) => r.cacheKey === 'expired')).toBeUndefined();
  });

  it('set with empty rates array is a no-op (do not cache error results)', async () => {
    const { repo, storage } = makeRepo();
    const svc = new RateCacheService(repo);
    await svc.set('k', 'fedex', 'a1', []);
    expect(storage).toHaveLength(0);
  });

  it('invalidateByAccount drops every entry for that account', async () => {
    const { repo, storage } = makeRepo();
    const svc = new RateCacheService(repo);
    await svc.set('k1', 'fedex', 'acct-1', [
      { carrier: 'fedex', carrierAccountId: 'acct-1', serviceCode: 'X', rateAmount: '1', currency: 'USD' },
    ]);
    await svc.set('k2', 'fedex', 'acct-1', [
      { carrier: 'fedex', carrierAccountId: 'acct-1', serviceCode: 'Y', rateAmount: '2', currency: 'USD' },
    ]);
    await svc.set('k3', 'ups', 'acct-2', [
      { carrier: 'ups', carrierAccountId: 'acct-2', serviceCode: 'Z', rateAmount: '3', currency: 'USD' },
    ]);
    expect(storage).toHaveLength(3);
    const dropped = await svc.invalidateByAccount('acct-1');
    expect(dropped).toBe(2);
    expect(storage).toHaveLength(1);
    expect(storage[0].carrierAccountId).toBe('acct-2');
  });
});
