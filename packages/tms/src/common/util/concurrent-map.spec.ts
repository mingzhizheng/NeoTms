import { concurrentMap } from './concurrent-map';

describe('concurrentMap', () => {
  it('preserves input order in the output regardless of completion order', async () => {
    const items = [10, 50, 5, 30, 1];
    const result = await concurrentMap(items, 3, async (n, i) => {
      await new Promise((r) => setTimeout(r, n));
      return `${i}:${n}`;
    });
    expect(result).toEqual(['0:10', '1:50', '2:5', '3:30', '4:1']);
  });

  it('caps in-flight promises at `concurrency`', async () => {
    let inFlight = 0;
    let peak = 0;
    await concurrentMap(Array.from({ length: 20 }, (_, i) => i), 4, async () => {
      inFlight++;
      peak = Math.max(peak, inFlight);
      await new Promise((r) => setTimeout(r, 10));
      inFlight--;
    });
    expect(peak).toBeLessThanOrEqual(4);
  });

  it('concurrency > items length reduces to items length (no extra workers)', async () => {
    const items = [1, 2, 3];
    const result = await concurrentMap(items, 100, async (n) => n * 2);
    expect(result).toEqual([2, 4, 6]);
  });

  it('returns empty array for empty input without spawning workers', async () => {
    const result = await concurrentMap([], 5, async () => {
      throw new Error('should not run');
    });
    expect(result).toEqual([]);
  });

  it('propagates rejections (mapper must catch if partial-success is desired)', async () => {
    await expect(
      concurrentMap([1, 2, 3], 2, async (n) => {
        if (n === 2) throw new Error('boom');
        return n;
      }),
    ).rejects.toThrow('boom');
  });
});
