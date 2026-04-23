/**
 * Minimal typings for USPS APIs v3.
 * Reference: https://developers.usps.com/domesticpricesv3
 *            https://developers.usps.com/Oauth
 */

export interface UspsTokenResponse {
  access_token: string;
  token_type?: string;
  expires_in: number;
  issued_at?: string;
  scope?: string;
}

export interface UspsTokenRequest {
  grant_type: 'client_credentials';
  client_id: string;
  client_secret: string;
}

export interface UspsBaseRatesRequest {
  originZIPCode: string;
  destinationZIPCode: string;
  weight: number;
  length: number;
  width: number;
  height: number;
  mailClass: string;
  processingCategory: string;
  destinationEntryFacilityType: string;
  rateIndicator: string;
  priceType: 'COMMERCIAL' | 'RETAIL';
  accountType?: string;
  accountNumber?: string;
  mailingDate?: string;
}

export interface UspsRateItem {
  SKU?: string;
  description?: string;
  priceType?: string;
  price: number;
  weight?: number;
  dimWeight?: number;
  fees?: unknown[];
  startDate?: string;
  endDate?: string;
  warnings?: unknown[];
  mailClass?: string;
  zone?: string;
}

export interface UspsBaseRatesResponse {
  totalBasePrice?: number;
  rates: UspsRateItem[];
}

export interface UspsErrorBody {
  error?: string;
  error_description?: string;
  errors?: Array<{ code?: string; message?: string; source?: unknown }>;
  message?: string;
}

/**
 * Optional USPS-specific overrides stored in `carrier_accounts.metadata.usps`.
 * Falls back to constants from usps.constants.ts when not set.
 */
export interface UspsAccountMetadata {
  priceType?: 'COMMERCIAL' | 'RETAIL';
  rateIndicator?: string;
  processingCategory?: string;
  destinationEntryFacilityType?: string;
  accountType?: string;
  mailingDate?: string;
}
