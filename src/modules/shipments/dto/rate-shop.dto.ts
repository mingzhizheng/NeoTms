import { Type } from 'class-transformer';
import { IsIn, IsOptional, IsString, ValidateNested } from 'class-validator';
import type { CarrierCode } from '../../accounts/entities/carrier-account.entity';
import { AddressDto } from './address.dto';
import { ParcelDto } from './parcel.dto';

export class RateShopDto {
  @IsIn(['fedex', 'ups', 'usps', 'easypost'])
  carrier!: CarrierCode;

  @IsOptional()
  @IsString()
  serviceCode?: string;

  @IsOptional()
  @IsString()
  carrierAccountId?: string;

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
