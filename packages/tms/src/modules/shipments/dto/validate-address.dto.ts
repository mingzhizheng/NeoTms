import { IsOptional, IsString, Length } from 'class-validator';

/**
 * POST /api/tms/validate-address — carrier-agnostic façade but the MVP only
 * supports USPS (US domestic).
 */
export class ValidateAddressDto {
  @IsString()
  @Length(1, 120)
  streetAddress!: string;

  @IsOptional()
  @IsString()
  @Length(0, 120)
  secondaryAddress?: string;

  @IsOptional()
  @IsString()
  @Length(0, 60)
  city?: string;

  @IsOptional()
  @IsString()
  @Length(0, 2)
  state?: string;

  @IsOptional()
  @IsString()
  @Length(5, 10)
  ZIPCode?: string;

  @IsOptional()
  @IsString()
  @Length(0, 120)
  firm?: string;

  @IsOptional()
  @IsString()
  @Length(0, 60)
  urbanization?: string;
}

export type AddressValidationStatus =
  | 'valid'               // DPVConfirmation = Y, no corrections
  | 'valid_with_changes'  // DPVConfirmation = Y, but USPS corrected something
  | 'missing_unit'        // DPVConfirmation = S or D (unit missing/bad)
  | 'undeliverable'       // DPVConfirmation = N
  | 'unknown';            // USPS didn't return a DPV code

export interface ValidateAddressResponse {
  status: AddressValidationStatus;
  normalized: {
    streetAddress?: string;
    secondaryAddress?: string;
    city?: string;
    state?: string;
    ZIPCode?: string;
    ZIPPlus4?: string;
    firm?: string;
  };
  metadata: {
    dpvConfirmation?: 'Y' | 'N' | 'S' | 'D';
    isBusiness?: boolean;
    isVacant?: boolean;
    carrierRoute?: string;
    deliveryPoint?: string;
  };
  corrections: Array<{ code?: string; text?: string }>;
  warnings: Array<{ code?: string; text?: string }>;
  carrier: 'usps';
}
