import { CarrierAccount, CarrierCode } from '../accounts/entities/carrier-account.entity';
import { Address, LabelFormat, ParcelDimensions } from '../shipments/entities/shipment.entity';
import { CarrierErrorCode } from '../../common/types/carrier-error.types';

export interface RateRequest {
  account: CarrierAccount;
  serviceCode?: string;
  parcel: ParcelDimensions;
  fromAddress: Address;
  toAddress: Address;
}

export interface RateSurcharge {
  /** Machine code, e.g. 'RESIDENTIAL', 'DAS', 'FUEL'. Carrier-normalized. */
  code: string;
  /** Human-readable label from the carrier, if available. */
  name: string;
  /** Decimal string in the same currency as the parent rate. */
  amount: string;
}

export interface RateResult {
  carrier: CarrierCode;
  carrierAccountId?: string;
  serviceCode: string;
  rateAmount: string;
  currency: string;
  deliveryDays?: number;
  /** Base freight charge before surcharges, if the carrier breaks it out. */
  baseAmount?: string;
  /** Itemized surcharges (residential, DAS, fuel, etc.); carriers that don't
   *  expose a breakdown should leave this undefined. */
  surcharges?: RateSurcharge[];
  errorCode?: CarrierErrorCode;
  errorMessage?: string;
  raw: Record<string, unknown>;
}

export interface CreateShipmentRequest extends RateRequest {
  serviceCode: string;
  labelFormat?: LabelFormat;
}

export interface CreateShipmentResult {
  trackingNo: string;
  labelFormat: LabelFormat;
  labelData?: Buffer;
  labelUrl?: string;
  rateAmount?: string;
  currency?: string;
  raw: Record<string, unknown>;
}

export interface TrackingEventDto {
  eventCode: string;
  description: string;
  location?: string;
  eventAt: Date;
  raw?: Record<string, unknown>;
}

export interface TrackRequest {
  account: CarrierAccount;
  trackingNo: string;
}

export interface VoidRequest {
  account: CarrierAccount;
  trackingNo: string;
  shipmentId?: string;
}

export interface VoidResult {
  voided: boolean;
  refundAmount?: string;
  raw: Record<string, unknown>;
}

/**
 * 所有承运商必须实现的统一适配接口。
 * Phase 1 只要求 rate/createShipment 必须实现；track/void 可选实现。
 */
export interface CarrierAdapter {
  readonly code: CarrierCode;

  rate(request: RateRequest): Promise<RateResult[]>;
  createShipment(request: CreateShipmentRequest): Promise<CreateShipmentResult>;
  track(request: TrackRequest): Promise<TrackingEventDto[]>;
  voidShipment(request: VoidRequest): Promise<VoidResult>;
}
