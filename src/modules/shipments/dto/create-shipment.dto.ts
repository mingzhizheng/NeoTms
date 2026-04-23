import { Type } from 'class-transformer';
import { IsIn, IsOptional, IsString, ValidateNested } from 'class-validator';
import type { CarrierCode } from '../../accounts/entities/carrier-account.entity';
import type { LabelFormat } from '../entities/shipment.entity';
import { AddressDto } from './address.dto';
import { ParcelDto } from './parcel.dto';

export class CreateShipmentBodyDto {
  @IsIn(['fedex', 'ups', 'usps', 'easypost'])
  carrier!: CarrierCode;

  @IsString()
  serviceCode!: string;

  @IsOptional()
  @IsString()
  carrierAccountId?: string;

  @IsOptional()
  @IsString()
  externalOrderId?: string;

  @IsOptional()
  @IsString()
  externalSystem?: string;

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
  @IsIn(['ZPL', 'PDF', 'PNG'])
  labelFormat?: LabelFormat;
}
