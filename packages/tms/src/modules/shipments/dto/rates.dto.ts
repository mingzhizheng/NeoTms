import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayUnique,
  IsArray,
  IsBoolean,
  IsIn,
  IsInt,
  IsNumber,
  IsOptional,
  Max,
  Min,
  ValidateNested,
} from 'class-validator';
import type { CarrierCode } from '../../accounts/entities/carrier-account.entity';
import { CarrierErrorCode } from '../../../common/types/carrier-error.types';
import type { RateStrategy, StrategyWeights } from '../rate-strategy';
import { AddressDto } from './address.dto';
import { ParcelDto } from './parcel.dto';

class WeightsDto implements StrategyWeights {
  @IsNumber()
  @Min(0)
  @Max(1)
  price!: number;

  @IsNumber()
  @Min(0)
  @Max(1)
  days!: number;

  @IsNumber()
  @Min(0)
  @Max(1)
  reliability!: number;
}

/**
 * Multi-carrier rate shopping request.
 * - `carriers` is optional; when omitted, the server queries every active
 *   carrier account for every implemented carrier.
 * - `strategy` controls ordering: cheapest (default) / fastest / weighted /
 *   preferred_carrier.
 * - `maxTransitDays` and `excludeServices` filter before sorting.
 * - `noCache: true` bypasses the rate cache for this request (fresh fetch).
 */
export class RatesDto {
  @IsOptional()
  @IsArray()
  @ArrayUnique()
  @ArrayMaxSize(4)
  @IsIn(['fedex', 'ups', 'usps', 'easypost'], { each: true })
  carriers?: CarrierCode[];

  @ValidateNested()
  @Type(() => ParcelDto)
  parcel!: ParcelDto;

  @ValidateNested()
  @Type(() => AddressDto)
  fromAddress!: AddressDto;

  @ValidateNested()
  @Type(() => AddressDto)
  toAddress!: AddressDto;

  @IsOptional()
  @IsIn(['cheapest', 'fastest', 'weighted', 'preferred_carrier'])
  strategy?: RateStrategy;

  @IsOptional()
  @ValidateNested()
  @Type(() => WeightsDto)
  weights?: WeightsDto;

  @IsOptional()
  @IsIn(['fedex', 'ups', 'usps', 'easypost'])
  preferredCarrier?: CarrierCode;

  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(30)
  maxTransitDays?: number;

  @IsOptional()
  @IsArray()
  excludeServices?: string[];

  @IsOptional()
  @IsBoolean()
  noCache?: boolean;
}

export type RatesErrorCode = CarrierErrorCode | 'NO_ACCOUNT';

export interface RatesErrorEntry {
  carrier: CarrierCode;
  carrierAccountId?: string;
  errorCode: RatesErrorCode;
  errorMessage: string;
}

export interface RatesResponseRate {
  carrier: CarrierCode;
  carrierAccountId: string;
  serviceCode: string;
  rateAmount: string;
  currency: string;
  deliveryDays?: number;
  baseAmount?: string;
  surcharges?: Array<{ code: string; name: string; amount: string }>;
}

export interface RatesCacheStats {
  /** number of (carrier, account) buckets whose rates came from cache */
  hits: number;
  /** number of (carrier, account) buckets that were freshly fetched */
  misses: number;
  /** total number of buckets considered in this request */
  total: number;
}

export interface RatesResponse {
  rates: RatesResponseRate[];
  errors: RatesErrorEntry[];
  strategy: RateStrategy;
  cache: RatesCacheStats;
}
