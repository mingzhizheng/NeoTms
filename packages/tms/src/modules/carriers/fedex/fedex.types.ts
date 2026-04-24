/**
 * Minimal typings for FedEx Rates API v1 sandbox.
 * Reference: https://developer.fedex.com/api/en-us/catalog/rate/v1/docs.html
 */

export interface FedexTokenResponse {
  access_token: string;
  token_type: string;
  expires_in: number;
  scope?: string;
}

export interface FedexRateRequestAddress {
  streetLines?: string[];
  city?: string;
  stateOrProvinceCode?: string;
  postalCode: string;
  countryCode: string;
  residential?: boolean;
}

export interface FedexWeight {
  units: 'LB' | 'KG';
  value: number;
}

export interface FedexDimensions {
  length: number;
  width: number;
  height: number;
  units: 'IN' | 'CM';
}

export interface FedexPackageLineItem {
  weight: FedexWeight;
  dimensions?: FedexDimensions;
}

export interface FedexRateRequestBody {
  accountNumber: { value: string };
  rateRequestControlParameters?: {
    returnTransitTimes?: boolean;
  };
  requestedShipment: {
    shipper: { address: FedexRateRequestAddress };
    recipient: { address: FedexRateRequestAddress };
    pickupType:
      | 'USE_SCHEDULED_PICKUP'
      | 'DROPOFF_AT_FEDEX_LOCATION'
      | 'CONTACT_FEDEX_TO_SCHEDULE';
    rateRequestType: Array<'ACCOUNT' | 'LIST' | 'PREFERRED'>;
    requestedPackageLineItems: FedexPackageLineItem[];
  };
}

export interface FedexMoney {
  amount: number;
  currency: string;
}

export interface FedexSurcharge {
  surchargeType?: string;
  description?: string;
  amount?: number;
  level?: string;
}

export interface FedexRatedShipmentDetail {
  rateType?: string;
  totalNetCharge: number | FedexMoney;
  totalBaseCharge?: number | FedexMoney;
  totalSurcharges?: number | FedexMoney;
  currency?: string;
  shipmentRateDetail?: {
    totalNetCharge?: FedexMoney;
    totalBaseCharge?: FedexMoney;
    surCharges?: FedexSurcharge[];
  };
  surcharges?: FedexSurcharge[];
}

export interface FedexOperationalDetail {
  transitTime?: string; // e.g. "FOUR_DAYS"
  deliveryDay?: string;
  deliveryDate?: string;
  commitDays?: number;
}

export interface FedexRateReplyDetail {
  serviceType: string;
  serviceName?: string;
  packagingType?: string;
  ratedShipmentDetails: FedexRatedShipmentDetail[];
  operationalDetail?: FedexOperationalDetail;
}

export interface FedexRateResponse {
  transactionId?: string;
  output: {
    rateReplyDetails: FedexRateReplyDetail[];
    quoteDate?: string;
  };
}

export interface FedexErrorBody {
  transactionId?: string;
  errors?: Array<{ code?: string; message?: string }>;
}

// ---------- Ship API v1 ----------

export interface FedexShipmentParty {
  contact?: { personName?: string; phoneNumber?: string; emailAddress?: string };
  address: FedexRateRequestAddress;
}

export interface FedexShipmentRequest {
  labelResponseOptions: 'LABEL' | 'URL_ONLY';
  accountNumber: { value: string };
  requestedShipment: {
    shipper: FedexShipmentParty;
    recipients: FedexShipmentParty[];
    serviceType: string;
    packagingType: string;
    pickupType?: string;
    shippingChargesPayment: { paymentType: 'SENDER' | 'RECIPIENT' | 'THIRD_PARTY' };
    labelSpecification: {
      imageType: 'PDF' | 'PNG' | 'ZPLII';
      labelStockType: string;
    };
    requestedPackageLineItems: FedexPackageLineItem[];
  };
}

export interface FedexPackageDocument {
  contentKey?: string;
  copiesToPrint?: number;
  contentType?: string;
  trackingNumber?: string;
  url?: string;
  encodedLabel?: string;
}

export interface FedexPieceResponse {
  trackingNumber?: string;
  packageDocuments?: FedexPackageDocument[];
}

export interface FedexTransactionShipment {
  masterTrackingNumber?: string;
  pieceResponses?: FedexPieceResponse[];
}

export interface FedexShipmentResponse {
  transactionId?: string;
  output: {
    transactionShipments?: FedexTransactionShipment[];
  };
}

// ---------- Track API v1 ----------

export interface FedexTrackRequestBody {
  includeDetailedScans?: boolean;
  trackingInfo: Array<{
    trackingNumberInfo: { trackingNumber: string };
  }>;
}

export interface FedexScanEvent {
  date?: string;
  eventType?: string;
  eventDescription?: string;
  scanLocation?: {
    city?: string;
    stateOrProvinceCode?: string;
    countryCode?: string;
    postalCode?: string;
  };
}

export interface FedexLatestStatusDetail {
  code?: string;
  derivedCode?: string;
  description?: string;
  scanLocation?: FedexScanEvent['scanLocation'];
}

export interface FedexTrackResult {
  trackingNumberInfo?: { trackingNumber?: string };
  latestStatusDetail?: FedexLatestStatusDetail;
  scanEvents?: FedexScanEvent[];
}

export interface FedexTrackResponse {
  output: {
    completeTrackResults?: Array<{
      trackingNumber?: string;
      trackResults?: FedexTrackResult[];
    }>;
  };
}
