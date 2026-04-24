import { applyStrategy, StrategyInputRate } from './rate-strategy';

function rate(
  carrier: 'fedex' | 'ups' | 'usps' | 'easypost',
  serviceCode: string,
  rateAmount: string,
  deliveryDays?: number,
): StrategyInputRate {
  return {
    carrier,
    carrierAccountId: `acct-${carrier}`,
    serviceCode,
    rateAmount,
    currency: 'USD',
    deliveryDays,
  };
}

describe('applyStrategy', () => {
  const rates: StrategyInputRate[] = [
    rate('fedex', 'FEDEX_GROUND', '15.20', 4),
    rate('fedex', 'PRIORITY_OVERNIGHT', '48.00', 1),
    rate('ups', '03', '14.75', 3),
    rate('ups', '02', '22.10', 2),
    rate('usps', 'GROUND_ADVANTAGE', '12.50', 5),
  ];

  it('cheapest returns rates sorted by price ascending', () => {
    const sorted = applyStrategy(rates, { strategy: 'cheapest' });
    expect(sorted.map((r) => r.rateAmount)).toEqual([
      '12.50',
      '14.75',
      '15.20',
      '22.10',
      '48.00',
    ]);
  });

  it('fastest returns rates sorted by deliveryDays ascending', () => {
    const sorted = applyStrategy(rates, { strategy: 'fastest' });
    expect(sorted[0].deliveryDays).toBe(1);
    expect(sorted[sorted.length - 1].deliveryDays).toBe(5);
  });

  it('preferred_carrier bubbles the preferred carrier to the top, then price asc', () => {
    const sorted = applyStrategy(rates, {
      strategy: 'preferred_carrier',
      preferredCarrier: 'ups',
    });
    expect(sorted[0].carrier).toBe('ups');
    expect(sorted[1].carrier).toBe('ups');
    // Within UPS, cheapest first
    expect(sorted[0].rateAmount).toBe('14.75');
    expect(sorted[1].rateAmount).toBe('22.10');
  });

  it('preferred_carrier without preference falls back to cheapest', () => {
    const sorted = applyStrategy(rates, { strategy: 'preferred_carrier' });
    expect(sorted[0].rateAmount).toBe('12.50');
  });

  it('maxTransitDays filters out slower services', () => {
    const sorted = applyStrategy(rates, {
      strategy: 'cheapest',
      maxTransitDays: 3,
    });
    expect(sorted.every((r) => (r.deliveryDays ?? 99) <= 3)).toBe(true);
    // UPS 03 (3d) + UPS 02 (2d) + FedEx Priority Overnight (1d) = 3 rates ≤ 3 days
    expect(sorted).toHaveLength(3);
    expect(sorted.map((r) => r.serviceCode).sort()).toEqual(
      ['02', '03', 'PRIORITY_OVERNIGHT'].sort(),
    );
  });

  it('excludeServices drops specific service codes', () => {
    const sorted = applyStrategy(rates, {
      strategy: 'cheapest',
      excludeServices: ['PRIORITY_OVERNIGHT', 'GROUND_ADVANTAGE'],
    });
    expect(sorted.every((r) => r.serviceCode !== 'PRIORITY_OVERNIGHT')).toBe(true);
    expect(sorted.every((r) => r.serviceCode !== 'GROUND_ADVANTAGE')).toBe(true);
    expect(sorted).toHaveLength(3);
  });

  it('weighted strategy balances price, days, reliability', () => {
    // When price weight dominates, result matches cheapest.
    const priceHeavy = applyStrategy(rates, {
      strategy: 'weighted',
      weights: { price: 1, days: 0, reliability: 0 },
    });
    expect(priceHeavy[0].rateAmount).toBe('12.50');

    // When days weight dominates, result matches fastest.
    const daysHeavy = applyStrategy(rates, {
      strategy: 'weighted',
      weights: { price: 0, days: 1, reliability: 0 },
    });
    expect(daysHeavy[0].deliveryDays).toBe(1);
  });

  it('weighted uses reliability when provider is supplied', () => {
    const reliable: StrategyInputRate[] = [
      rate('fedex', 'A', '10.00', 3),
      rate('ups', 'B', '10.00', 3),
    ];
    // With equal price and days, UPS wins if it's more reliable.
    const sorted = applyStrategy(reliable, {
      strategy: 'weighted',
      weights: { price: 0, days: 0, reliability: 1 },
      reliabilityProvider: (carrier) => (carrier === 'ups' ? 0.99 : 0.5),
    });
    expect(sorted[0].carrier).toBe('ups');
  });

  it('deterministic tie-break: equal price → alphabetical carrier → alphabetical serviceCode', () => {
    const tied: StrategyInputRate[] = [
      rate('ups', 'ZZ', '10.00', 3),
      rate('fedex', 'AA', '10.00', 3),
      rate('fedex', 'BB', '10.00', 3),
    ];
    const sorted = applyStrategy(tied, { strategy: 'cheapest' });
    expect(sorted.map((r) => `${r.carrier}:${r.serviceCode}`)).toEqual([
      'fedex:AA',
      'fedex:BB',
      'ups:ZZ',
    ]);
  });

  it('empty input returns empty array', () => {
    expect(applyStrategy([], { strategy: 'cheapest' })).toEqual([]);
  });

  it('undefined deliveryDays treated as "slowest possible" in fastest mode', () => {
    const withUnknowns: StrategyInputRate[] = [
      rate('fedex', 'A', '10.00', undefined),
      rate('ups', 'B', '20.00', 2),
    ];
    const sorted = applyStrategy(withUnknowns, { strategy: 'fastest' });
    expect(sorted[0].carrier).toBe('ups'); // known 2-day beats unknown
  });
});
