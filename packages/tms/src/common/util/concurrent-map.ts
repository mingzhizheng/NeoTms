/**
 * Run `mapper` over each item in `items` with at most `concurrency`
 * promises in flight at any time. Preserves input order in the result
 * array. Resolves regardless of individual rejections — wrap with
 * try/catch inside `mapper` if you want failure-handling control.
 */
export async function concurrentMap<T, R>(
  items: readonly T[],
  concurrency: number,
  mapper: (item: T, index: number) => Promise<R>,
): Promise<R[]> {
  if (items.length === 0) return [];
  const cap = Math.max(1, Math.min(concurrency, items.length));
  const results: R[] = new Array(items.length);
  let cursor = 0;

  async function worker(): Promise<void> {
    while (true) {
      const idx = cursor++;
      if (idx >= items.length) return;
      results[idx] = await mapper(items[idx], idx);
    }
  }

  await Promise.all(Array.from({ length: cap }, () => worker()));
  return results;
}
