import { Column, CreateDateColumn, Entity, Index, PrimaryColumn } from 'typeorm';
import type { CarrierCode } from '../../accounts/entities/carrier-account.entity';

export interface CachedRateQuote {
  carrier: CarrierCode;
  carrierAccountId: string;
  serviceCode: string;
  rateAmount: string;
  currency: string;
  deliveryDays?: number;
  baseAmount?: string;
  surcharges?: Array<{ code: string; name: string; amount: string }>;
}

@Entity({ name: 'rate_cache' })
@Index('idx_rate_cache_expires', ['expiresAt'])
@Index('idx_rate_cache_account', ['carrierAccountId'])
export class RateCache {
  @PrimaryColumn({ type: 'varchar', length: 64, name: 'cache_key' })
  cacheKey!: string;

  @Column({ type: 'varchar', length: 16 })
  carrier!: CarrierCode;

  @Column({ type: 'uuid', name: 'carrier_account_id' })
  carrierAccountId!: string;

  @Column({ type: 'jsonb', name: 'rates_payload' })
  ratesPayload!: CachedRateQuote[];

  @Column({ type: 'integer', default: 0, name: 'rate_count' })
  rateCount!: number;

  @Column({ type: 'timestamptz', name: 'expires_at' })
  expiresAt!: Date;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt!: Date;

  @Column({ type: 'integer', default: 0, name: 'hit_count' })
  hitCount!: number;

  @Column({ type: 'timestamptz', nullable: true, name: 'last_hit_at' })
  lastHitAt!: Date | null;
}
