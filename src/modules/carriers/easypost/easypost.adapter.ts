import { Injectable, Logger, ServiceUnavailableException } from '@nestjs/common';
import EasyPostClient from '@easypost/api';
import { AccountsService } from '../../accounts/accounts.service';
import { CarrierCode } from '../../accounts/entities/carrier-account.entity';
import { Address } from '../../shipments/entities/shipment.entity';
import {
  CarrierAdapter,
  CreateShipmentRequest,
  CreateShipmentResult,
  RateRequest,
  RateResult,
  TrackRequest,
  TrackingEventDto,
  VoidRequest,
  VoidResult,
} from '../carrier.interface';

interface EasyPostRate {
  id: string;
  service: string;
  carrier: string;
  rate: string;
  currency: string;
  delivery_days?: number;
}

interface EasyPostShipment {
  id: string;
  tracking_code: string;
  selected_rate?: { id: string; rate: string; currency: string };
  postage_label?: { label_zpl_url?: string; label_url?: string; label_file_type?: string };
  rates?: EasyPostRate[];
}

interface EasyPostTrackingDetail {
  status: string;
  message: string;
  datetime: string;
  tracking_location?: { city?: string; state?: string; country?: string };
}

/**
 * EasyPost 聚合适配器 — Phase 1 的可用承运商（提供 test key 免费额度）。
 * test mode 不会真正扣费或实际发货。
 */
@Injectable()
export class EasyPostAdapter implements CarrierAdapter {
  readonly code: CarrierCode = 'easypost';
  private readonly logger = new Logger(EasyPostAdapter.name);

  constructor(private readonly accountsService: AccountsService) {}

  private getClient(apiKey: string): InstanceType<typeof EasyPostClient> {
    return new EasyPostClient(apiKey);
  }

  private requireKey(request: { account: RateRequest['account'] }): string {
    const key = this.accountsService.decryptApiKey(request.account);
    if (!key) {
      throw new ServiceUnavailableException(
        `EasyPost 账号 ${request.account.id} 未配置 API Key`,
      );
    }
    return key;
  }

  private mapAddress(address: Address): Record<string, unknown> {
    return {
      name: address.name,
      street1: address.street1,
      street2: address.street2,
      city: address.city,
      state: address.state,
      zip: address.postalCode,
      country: address.country,
      phone: address.phone,
      email: address.email,
    };
  }

  async rate(request: RateRequest): Promise<RateResult[]> {
    const client = this.getClient(this.requireKey(request));
    const shipment = (await client.Shipment.create({
      from_address: this.mapAddress(request.fromAddress),
      to_address: this.mapAddress(request.toAddress),
      parcel: {
        length: request.parcel.lengthIn,
        width: request.parcel.widthIn,
        height: request.parcel.heightIn,
        weight: request.parcel.weightLb * 16, // EasyPost weight in oz
      },
    })) as unknown as EasyPostShipment;

    const rates = shipment.rates ?? [];
    return rates.map((r) => ({
      carrier: 'easypost',
      serviceCode: r.service,
      rateAmount: r.rate,
      currency: r.currency,
      deliveryDays: r.delivery_days,
      raw: r as unknown as Record<string, unknown>,
    }));
  }

  async createShipment(request: CreateShipmentRequest): Promise<CreateShipmentResult> {
    const client = this.getClient(this.requireKey(request));
    const shipment = (await client.Shipment.create({
      from_address: this.mapAddress(request.fromAddress),
      to_address: this.mapAddress(request.toAddress),
      parcel: {
        length: request.parcel.lengthIn,
        width: request.parcel.widthIn,
        height: request.parcel.heightIn,
        weight: request.parcel.weightLb * 16,
      },
    })) as unknown as EasyPostShipment;

    const targetRate = (shipment.rates ?? []).find(
      (r) => r.service.toLowerCase() === request.serviceCode.toLowerCase(),
    );
    if (!targetRate) {
      throw new ServiceUnavailableException(
        `EasyPost 未返回服务 ${request.serviceCode} 的 rate`,
      );
    }

    const bought = (await client.Shipment.buy(
      shipment.id,
      targetRate.id,
    )) as unknown as EasyPostShipment;

    const labelUrl =
      bought.postage_label?.label_zpl_url ?? bought.postage_label?.label_url ?? null;

    return {
      trackingNo: bought.tracking_code,
      labelFormat: bought.postage_label?.label_zpl_url
        ? 'ZPL'
        : (bought.postage_label?.label_file_type?.toUpperCase() as CreateShipmentResult['labelFormat']) ??
          'PDF',
      labelUrl: labelUrl ?? undefined,
      rateAmount: bought.selected_rate?.rate,
      currency: bought.selected_rate?.currency,
      raw: bought as unknown as Record<string, unknown>,
    };
  }

  async track(request: TrackRequest): Promise<TrackingEventDto[]> {
    const client = this.getClient(this.requireKey(request));
    const tracker = (await client.Tracker.create({
      tracking_code: request.trackingNo,
    })) as unknown as { tracking_details?: EasyPostTrackingDetail[] };

    const details = tracker.tracking_details ?? [];
    return details.map((d) => ({
      eventCode: d.status,
      description: d.message,
      location: d.tracking_location
        ? [d.tracking_location.city, d.tracking_location.state, d.tracking_location.country]
            .filter(Boolean)
            .join(', ')
        : undefined,
      eventAt: new Date(d.datetime),
      raw: d as unknown as Record<string, unknown>,
    }));
  }

  async voidShipment(request: VoidRequest): Promise<VoidResult> {
    this.logger.warn(`EasyPost test mode 不支持真实 void，${request.trackingNo} 仅本地标记`);
    return {
      voided: true,
      raw: { note: 'EasyPost test mode: void is local-only' },
    };
  }
}
