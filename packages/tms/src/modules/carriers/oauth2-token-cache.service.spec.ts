import { OAuth2TokenCache } from './oauth2-token-cache.service';

describe('OAuth2TokenCache', () => {
  let cache: OAuth2TokenCache;

  beforeEach(() => {
    cache = new OAuth2TokenCache();
  });

  it('returns cached token when still valid', async () => {
    const loader = jest.fn().mockResolvedValue({ token: 't1', expiresInSeconds: 3600 });
    const a = await cache.getOrLoad('k', loader);
    const b = await cache.getOrLoad('k', loader);
    expect(a).toBe('t1');
    expect(b).toBe('t1');
    expect(loader).toHaveBeenCalledTimes(1);
  });

  it('refreshes token when expired (inside skew)', async () => {
    const loader = jest
      .fn()
      .mockResolvedValueOnce({ token: 't1', expiresInSeconds: 30 })
      .mockResolvedValueOnce({ token: 't2', expiresInSeconds: 3600 });
    const a = await cache.getOrLoad('k', loader, 60_000);
    const b = await cache.getOrLoad('k', loader, 60_000);
    expect(a).toBe('t1');
    expect(b).toBe('t2');
    expect(loader).toHaveBeenCalledTimes(2);
  });

  it('deduplicates concurrent in-flight refreshes', async () => {
    let resolveFn: (v: { token: string; expiresInSeconds: number }) => void = () => {};
    const loader = jest.fn().mockImplementation(
      () =>
        new Promise((resolve) => {
          resolveFn = resolve;
        }),
    );
    const p1 = cache.getOrLoad('k', loader);
    const p2 = cache.getOrLoad('k', loader);
    resolveFn({ token: 't-shared', expiresInSeconds: 3600 });
    const [a, b] = await Promise.all([p1, p2]);
    expect(a).toBe('t-shared');
    expect(b).toBe('t-shared');
    expect(loader).toHaveBeenCalledTimes(1);
  });

  it('drops cache entry when loader rejects', async () => {
    const loader = jest
      .fn()
      .mockRejectedValueOnce(new Error('boom'))
      .mockResolvedValueOnce({ token: 't-ok', expiresInSeconds: 3600 });
    await expect(cache.getOrLoad('k', loader)).rejects.toThrow('boom');
    const b = await cache.getOrLoad('k', loader);
    expect(b).toBe('t-ok');
    expect(loader).toHaveBeenCalledTimes(2);
  });

  it('invalidate removes the entry', async () => {
    const loader = jest
      .fn()
      .mockResolvedValueOnce({ token: 't1', expiresInSeconds: 3600 })
      .mockResolvedValueOnce({ token: 't2', expiresInSeconds: 3600 });
    await cache.getOrLoad('k', loader);
    cache.invalidate('k');
    const b = await cache.getOrLoad('k', loader);
    expect(b).toBe('t2');
    expect(loader).toHaveBeenCalledTimes(2);
  });
});
