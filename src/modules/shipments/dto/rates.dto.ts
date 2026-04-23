import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayUnique,
  IsArray,
  IsIn,
  IsOptional,
  ValidateNested,
} from 'class-validator';
import type { CarrierCode } from '../../accounts/entities/carrier-account.entity';
import { CarrierErrorCode } from '../../../common/types/carrier-error.types';
import { AddressDto } from './address.dto';
import { ParcelDto } from './parcel.dto';

/**
 * Multi-carrier rate shopping request.
 * - `carriers` is optional; when omitted, the server queries every active
 *   carrier account for every implemented carrier and returns aggregated
 *   rates sorted by price.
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
}

export type RatesErrorCode = CarrierErrorCode | 'NO_ACCOUNT';

export interface RatesErrorEntry {
  carrier: CarrierCode;
  carrierAccountId?: string;
  errorCode: RatesErrorCode;
  errorMessage: string;
}

export interface RatesResponse {
  rates: Array<{
    carrier: CarrierCode;
    carrierAccountId: string;
    serviceCode: string;
    rateAmount: string;
    currency: string;
    deliveryDays?: number;
  }>;
  errors: RatesErrorEntry[];
}
