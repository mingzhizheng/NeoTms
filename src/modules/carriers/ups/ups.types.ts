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
