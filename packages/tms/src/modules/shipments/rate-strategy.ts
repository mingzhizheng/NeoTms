import type { CarrierCode } from '../accounts/entities/carrier-account.entity';

export type RateStrategy =
  | 'cheapest'
  | 'fastest'
  | 'weighted'
  | 'preferred_carrier';

export interface StrategyWeights {
  /** 0..1; higher means "prefer cheaper" more */
  price: number;
  /** 0..1; higher means "prefer fewer transit days" more */
  days: number;
  /** 0..1; higher means "prefer more reliable carrier×service" more */
  reliability: number;
}

export const DEFAULT_WEIGHTS: StrategyWeights = {
  price: 0.6,
  days: 0.3,
  reliability: 0.1,
};

/** Rate shape the strategy engine accepts — a minimal contract. */
export interface StrategyInputRate {
  carrier: CarrierCode;
  carrierAccountId: string;
  serviceCode: string;
  rateAmount: string; // decimal string
  currency: string;
  deliveryDays?: number;
}

export interface StrategyContext {
  strategy: RateStrategy;
  maxTransitDays?: number;
  excludeServices?: string[];
  preferredCarrier?: CarrierCode;
  weights?: StrategyWeights;
  /**
   * Optional lookup for reliability scores in [0, 1]. Returning `undefined`
   * means "no data yet" and the strategy should fall back gracefully.
   */
  reliabilityProvider?: (carrier: CarrierCode, serviceCode: string) => number | undefined;
}

/**
 * Filter rates by transit-days cap and excluded service codes, then sort per
 * the chosen strategy. Deterministic: equal scores tie-break by (price asc,
 * carrier alphabetical, serviceCode alphabetical) so test output is stable.
 */
export function applyStrategy<T extends StrategyInputRate>(
  rates: T[],
  ctx: StrategyContext,
): T[] {
  const filtered = rates.filter((r) => {
    if (ctx.maxTransitDays !== undefined && r.deliveryDays !== undefined) {
      if (r.deliveryDays > ctx.maxTransitDays) return false;
    }
    if (ctx.excludeServices && ctx.excludeServices.length > 0) {
      if (ctx.excludeServices.includes(r.serviceCode)) return false;
    }
    return true;
  });

  // Tie-break helpers applied to all strategies.
  const tieBreak = (a: T, b: T): number => {
    const pa = Number(a.rateAmount);
    const pb = Number(b.rateAmount);
    if (pa !== pb) return pa - pb;
    const c = a.carrier.localeCompare(b.carrier);
    if (c !== 0) return c;
    return a.serviceCode.localeCompare(b.serviceCode);
  };

  switch (ctx.strategy) {
    case 'cheapest':
      return [...filtered].sort(
        (a, b) => Number(a.rateAmount) - Number(b.rateAmount) || tieBreak(a, b),
      );

    case 'fastest':
      return [...filtered].sort((a, b) => {
        const da = a.deliveryDays ?? Number.POSITIVE_INFINITY;
        const db = b.deliveryDays ?? Number.POSITIVE_INFINITY;
        if (da !== db) return da - db;
        return tieBreak(a, b);
      });

    case 'preferred_carrier': {
      if (!ctx.preferredCarrier) {
        // Fall back to cheapest when preferredCarrier wasn't supplied.
        return applyStrategy(filtered, { ...ctx, strategy: 'cheapest' });
      }
      return [...filtered].sort((a, b) => {
        const ap = a.carrier === ctx.preferredCarrier ? 0 : 1;
        const bp = b.carrier === ctx.preferredCarrier ? 0 : 1;
        if (ap !== bp) return ap - bp;
        return tieBreak(a, b);
      });
    }

    case 'weighted': {
      const w = normalizeWeights(ctx.weights ?? DEFAULT_WEIGHTS);
      const maxPrice = Math.max(...filtered.map((r) => Number(r.rateAmount)), 1);
      const maxDays = Math.max(
        ...filtered.map((r) => r.deliveryDays ?? 0),
        1,
      );
      const scored = filtered.map((r) => {
        const normPrice = Number(r.rateAmount) / maxPrice; // 0..1, lower is better
        const normDays = (r.deliveryDays ?? maxDays) / maxDays;
        const reliability =
          ctx.reliabilityProvider?.(r.carrier, r.serviceCode) ?? 0.5;
        // Lower score is better; reliability enters with flipped sign.
        const score =
          normPrice * w.price +
          normDays * w.days +
          (1 - reliability) * w.reliability;
        return { r, score };
      });
      scored.sort((a, b) => {
        if (a.score !== b.score) return a.score - b.score;
        return tieBreak(a.r, b.r);
      });
      return scored.map((s) => s.r);
    }
  }
}

function normalizeWeights(w: StrategyWeights): StrategyWeights {
  const total = w.price + w.days + w.reliability;
  if (total <= 0) return DEFAULT_WEIGHTS;
  return {
    price: w.price / total,
    days: w.days / total,
    reliability: w.reliability / total,
  };
}
