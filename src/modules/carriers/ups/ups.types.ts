/**
 * Minimal typings for UPS Rating API v2409 sandbox.
 * Reference: https://developer.ups.com/api/reference/rating/appendix
 */

export interface UpsTokenResponse {
  token_type?: string;
  issued_at?: string;
  client_id?: string;
  access_token: string;
  expires_in: string | number;
  scope?: string;
  refresh_token_expires_in?: string;
  refresh_token_status?: string;
  refresh_token_issued_at?: string;
  status?: string;
}

export interface UpsAddress {
  AddressLine?: string | string[];
  City?: string;
  StateProvinceCode?: string;
  PostalCode: string;
  CountryCode: string;
}

export interface UpsShipperRecipient {
  Name?: string;
  ShipperNumber?: string;
  Address: UpsAddress;
}

export interface UpsPackage {
  PackagingType: { Code: string; Description?: string };
  Dimensions?: {
    UnitOfMeasurement: { Code: 'IN' | 'CM' };
    Length: string;
    Width: string;
    Height: string;
  };
  PackageWeight: {
    UnitOfMeasurement: { Code: 'LBS' | 'KGS' };
    Weight: string;
  };
}

export interface UpsShipment {
  Shipper: UpsShipperRecipient;
  ShipTo: UpsShipperRecipient;
  ShipFrom?: UpsShipperRecipient;
  Service?: { Code: string; Description?: string };
  Package: UpsPackage | UpsPackage[];
  PaymentDetails?: unknown;
}

export interface UpsRateRequestBody {
  RateRequest: {
    Request?: { TransactionReference?: { CustomerContext?: string } };
    Shipment: UpsShipment;
  };
}

export interface UpsTotalCharges {
  CurrencyCode: string;
  MonetaryValue: string;
}

export interface UpsRatedShipment {
  Service: { Code: string; Description?: string };
  TotalCharges: UpsTotalCharges;
  GuaranteedDelivery?: {
    BusinessDaysInTransit?: string;
    DeliveryByTime?: string;
  };
}

export interface UpsRateResponse {
  RateResponse: {
    Response?: {
      ResponseStatus?: { Code: string; Description?: string };
    };
    RatedShipment: UpsRatedShipment | UpsRatedShipment[];
  };
}

export interface UpsErrorBody {
  response?: {
    errors?: Array<{ code?: string; message?: string }>;
  };
}

// ---------- Shipping API v2409 ----------

export interface UpsShippingPaymentInformation {
  ShipmentCharge: {
    Type: '01' | '02' | '03';
    BillShipper: { AccountNumber: string };
  };
}

export interface UpsShippingShipmentRequest {
  ShipmentRequest: {
    Request?: { SubVersion?: string; TransactionReference?: { CustomerContext?: string } };
    Shipment: {
      Description?: string;
      Shipper: UpsShipperRecipient;
      ShipTo: UpsShipperRecipient;
      ShipFrom?: UpsShipperRecipient;
      PaymentInformation: UpsShippingPaymentInformation;
      Service: { Code: string; Description?: string };
      Package: UpsPackage | UpsPackage[];
    };
    LabelSpecification: {
      LabelImageFormat: { Code: 'GIF' | 'ZPL' | 'EPL' | 'SPL' };
      LabelStockSize?: { Height: string; Width: string };
    };
  };
}

export interface UpsShippingPackageResults {
  TrackingNumber: string;
  ShippingLabel?: { GraphicImage?: string; HTMLImage?: string; ImageFormat?: { Code?: string } };
  BaseServiceCharge?: { CurrencyCode: string; MonetaryValue: string };
  ServiceOptionsCharges?: { CurrencyCode: string; MonetaryValue: string };
  ShippingCharges?: { CurrencyCode: string; MonetaryValue: string };
}

export interface UpsShippingResponse {
  ShipmentResponse: {
    Response?: { ResponseStatus?: { Code: string; Description?: string } };
    ShipmentResults: {
      ShipmentIdentificationNumber?: string;
      PackageResults: UpsShippingPackageResults | UpsShippingPackageResults[];
    };
  };
}

// ---------- Tracking API v1 ----------

export interface UpsTrackingActivity {
  date?: string; // YYYYMMDD
  time?: string; // HHMMSS
  gmtDate?: string;
  gmtTime?: string;
  gmtOffset?: string;
  status?: { code?: string; description?: string; statusCode?: string; type?: string };
  location?: {
    address?: {
      city?: string;
      stateProvince?: string;
      country?: string;
      postalCode?: string;
    };
    slic?: string;
  };
}

export interface UpsTrackingPackage {
  trackingNumber?: string;
  activity?: UpsTrackingActivity[];
}

export interface UpsTrackingShipment {
  package?: UpsTrackingPackage[];
  shipperNumber?: string;
}

export interface UpsTrackingResponse {
  trackResponse: {
    shipment?: UpsTrackingShipment[];
  };
}
