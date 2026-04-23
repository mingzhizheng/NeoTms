import {
  IsBoolean,
  IsIn,
  IsObject,
  IsOptional,
  IsString,
  Length,
} from 'class-validator';
import type { CarrierCode, ProviderType } from '../entities/carrier-account.entity';

export class CreateAccountDto {
  @IsIn(['fedex', 'ups', 'usps', 'easypost'])
  carrier!: CarrierCode;

  @IsString()
  @Length(1, 128)
  displayName!: string;

  @IsOptional()
  @IsString()
  @Length(1, 128)
  accountNo?: string;

  @IsOptional()
  @IsString()
  apiKey?: string;

  @IsIn(['direct', 'easypost'])
  @IsOptional()
  providerType?: ProviderType;

  @IsOptional()
  @IsBoolean()
  isActive?: boolean;

  @IsOptional()
  @IsObject()
  metadata?: Record<string, unknown>;
}

export class UpdateAccountDto {
  @IsOptional()
  @IsString()
  @Length(1, 128)
  displayName?: string;

  @IsOptional()
  @IsString()
  @Length(1, 128)
  accountNo?: string;

  @IsOptional()
  @IsString()
  apiKey?: string;

  @IsOptional()
  @IsBoolean()
  isActive?: boolean;

  @IsOptional()
  @IsObject()
  metadata?: Record<string, unknown>;
}
