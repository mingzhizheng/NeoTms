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

// ---------- Addresses v3 ----------

/**
 * Response from `GET /addresses/v3/address`. Most fields echo the input
 * back; USPS corrections appear in `firm`, `streetAddress`, `city`,
 * `state`, `ZIPCode`, `ZIPPlus4`. `additionalInfo.DPVConfirmation` is the
 * key delivery confirmation code: Y = deliverable, N = not deliverable,
 * S = deliverable (secondary unit info missing/bad), D = deliverable with
 * missing secondary info.
 */
export interface UspsAddressResponse {
  address?: {
    streetAddress?: string;
    streetAddressAbbreviation?: string;
    secondaryAddress?: string;
    cityAbbreviation?: string;
    city?: string;
    state?: string;
    ZIPCode?: string;
    ZIPPlus4?: string;
    urbanization?: string;
    firm?: string;
  };
  additionalInfo?: {
    deliveryPoint?: string;
    carrierRoute?: string;
    DPVConfirmation?: 'Y' | 'N' | 'S' | 'D';
    DPVCMRA?: 'Y' | 'N';
    business?: 'Y' | 'N';
    centralDeliveryPoint?: 'Y' | 'N';
    vacant?: 'Y' | 'N';
  };
  corrections?: Array<{
    code?: string;
    text?: string;
  }>;
  matches?: unknown[];
  warnings?: Array<{
    code?: string;
    text?: string;
  }>;
}

// ---------- Domestic Labels v3 ----------

export interface UspsLabelAddress {
  firstName?: string;
  lastName?: string;
  firm?: string;
  streetAddress: string;
  secondaryAddress?: string;
  city: string;
  state: string;
  ZIPCode: string;
  ZIPPlus4?: string;
}

export interface UspsLabelPackageDescription {
  mailClass: string;
  weight: number;
  length?: number;
  width?: number;
  height?: number;
  processingCategory: string;
  rateIndicator: string;
  destinationEntryFacilityType: string;
  mailingDate: string;
  extraServices?: number[];
}

export interface UspsLabelRequest {
  imageInfo: {
    imageType: 'PDF' | 'TIFF' | 'SVG' | 'JPG' | 'ZPL203DPI' | 'ZPL300DPI';
    labelType: '4X6LABEL' | '6X4LABEL' | string;
  };
  toAddress: UspsLabelAddress;
  fromAddress: UspsLabelAddress;
  packageDescription: UspsLabelPackageDescription;
}

export interface UspsLabelMetadata {
  trackingNumber?: string;
  postageCost?: number;
  zone?: string;
  commitment?: { commitmentName?: string; scheduledDeliveryDate?: string };
  permitHolderName?: string;
  bannerText?: string;
}

// ---------- Tracking v3 ----------

export interface UspsTrackingEvent {
  eventType?: string;
  eventTimestamp?: string; // ISO 8601
  eventCity?: string;
  eventState?: string;
  eventCountry?: string;
  eventZIP?: string;
}

export interface UspsTrackingResponse {
  trackingNumber?: string;
  status?: string;
  statusCategory?: string;
  trackingEvents?: UspsTrackingEvent[];
}
