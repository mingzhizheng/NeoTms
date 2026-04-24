import { Injectable, Logger, NotImplementedException, ServiceUnavailableException } from '@nestjs/common';
import axios, { AxiosInstance } from 'axios';
import { AccountsService } from '../../accounts/accounts.service';
import { CarrierAccount, CarrierCode } from '../../accounts/entities/carrier-account.entity';
import { FedexCredentials, isFedexCredentials } from '../../../common/types/carrier-credentials.types';
import { CarrierErrorCode } from '../../../common/types/carrier-error.types';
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
import { CarrierErrorMapper } from '../carrier-error.mapper';
import { OAuth2TokenCache } from '../oauth2-token-cache.service';
import {
  FedexPackageLineItem,
  FedexRateRequestBody,
  FedexRateResponse,
  FedexScanEvent,
  FedexShipmentParty,
  FedexShipmentRequest,
  FedexShipmentResponse,
  FedexTokenResponse,
  FedexTrackRequestBody,
  FedexTrackResponse,
} from './fedex.types';
import { Address, LabelFormat } from '../../shipments/entities/shipment.entity';

const DEFAULT_TIMEOUT_MS = 8000;
const MAX_LABEL_BYTES = 10 * 1024 * 1024; // 10 MB hard cap on decoded label payload

@Injectable()
export class FedexAdapter implements CarrierAdapter {
  readonly code: CarrierCode = 'fedex';
  private readonly logger = new Logger(FedexAdapter.name);
  private readonly http: AxiosInstance;

  constructor(
    private readonly accountsService: AccountsService,
    private readonly tokenCache: OAuth2TokenCache,
    private readonly errorMapper: CarrierErrorMapper,
  ) {
    const baseURL = process.env.FEDEX_API_BASE ?? 'https://apis-sandbox.fedex.com';
    const timeout = Number(process.env.CARRIER_HTTP_TIMEOUT_MS ?? DEFAULT_TIMEOUT_MS);
    this.http = axios.create({ baseURL, timeout });

    this.errorMapper.register('fedex', (err) => {
      const payload = (err as { response?: { data?: { errors?: Array<{ code?: string; message?: string }> } } })
        ?.response?.data?.errors?.[0];
      if (!payload?.code) return null;
      const code = payload.code;
      if (code.includes('AUTH')) {
        return { errorCode: CarrierErrorCode.AUTH, errorMessage: payload.message ?? 'FedEx auth error' };
      }
      if (code.includes('INVALID') || code.includes('VALIDATION')) {
        return {
          errorCode: CarrierErrorCode.INVALID_REQUEST,
          errorMessage: payload.message ?? 'FedEx validation error',
        };
      }
      if (code.includes('UNAVAILABLE') || code.includes('SYSTEM')) {
        return {
          errorCode: CarrierErrorCode.SERVICE_UNAVAILABLE,
          errorMessage: payload.message ?? 'FedEx unavailable',
        };
      }
      return { errorCode: CarrierErrorCode.UNKNOWN, errorMessage: payload.message ?? code };
    });
  }

  private requireCredentials(account: CarrierAccount): FedexCredentials {
    const creds = this.accountsService.decryptCredentials<unknown>(account);
    if (!creds || !isFedexCredentials(creds)) {
      throw new ServiceUnavailableException(
        `FedEx 账号 ${account.id} 凭据缺失或格式错误（期望 {clientId, clientSecret, accountNumber}）`,
      );
    }
    return creds;
  }

  private tokenCacheKey(account: CarrierAccount): string {
    return `fedex:${account.id}`;
  }

  private async getAccessToken(account: CarrierAccount): Promise<string> {
    const creds = this.requireCredentials(account);
    return this.tokenCache.getOrLoad(this.tokenCacheKey(account), async () => {
      const body = new URLSearchParams({
        grant_type: 'client_credentials',
        client_id: creds.clientId,
        client_secret: creds.clientSecret,
      });
      const res = await this.http.post<FedexTokenResponse>('/oauth/token', body.toString(), {
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      });
      return { token: res.data.access_token, expiresInSeconds: res.data.expires_in };
    });
  }

  private buildBody(request: RateRequest, creds: FedexCredentials): FedexRateRequestBody {
    const item: FedexPackageLineItem = {
      weight: { units: 'LB', value: request.parcel.weightLb },
      dimensions: {
        length: request.parcel.lengthIn,
        width: request.parcel.widthIn,
        height: request.parcel.heightIn,
        units: 'IN',
      },
    };

    return {
      accountNumber: { value: creds.accountNumber },
      rateRequestControlParameters: { returnTransitTimes: true },
      requestedShipment: {
        shipper: {
          address: {
            streetLines: [request.fromAddress.street1].filter((s): s is string => Boolean(s)),
            city: request.fromAddress.city,
            stateOrProvinceCode: request.fromAddress.state,
            postalCode: request.fromAddress.postalCode,
            countryCode: request.fromAddress.country,
          },
        },
        recipient: {
          address: {
            streetLines: [request.toAddress.street1].filter((s): s is string => Boolean(s)),
            city: request.toAddress.city,
            stateOrProvinceCode: request.toAddress.state,
            postalCode: request.toAddress.postalCode,
            countryCode: request.toAddress.country,
          },
        },
        pickupType: 'DROPOFF_AT_FEDEX_LOCATION',
        rateRequestType: ['ACCOUNT', 'LIST'],
        requestedPackageLineItems: [item],
      },
    };
  }

  private extractAmount(detail: FedexRateResponse['output']['rateReplyDetails'][number]): {
    amount: string;
    currency: string;
  } | null {
    const first = detail.ratedShipmentDetails?.[0];
    if (!first) return null;
    if (first.shipmentRateDetail?.totalNetCharge) {
      return {
        amount: String(first.shipmentRateDetail.totalNetCharge.amount),
        currency: first.shipmentRateDetail.totalNetCharge.currency,
      };
    }
    if (typeof first.totalNetCharge === 'number') {
      return { amount: String(first.totalNetCharge), currency: first.currency ?? 'USD' };
    }
    if (first.totalNetCharge && typeof first.totalNetCharge === 'object') {
      return {
        amount: String(first.totalNetCharge.amount),
        currency: first.totalNetCharge.currency,
      };
    }
    return null;
  }

  private extractBreakdown(
    detail: FedexRateResponse['output']['rateReplyDetails'][number],
  ): { baseAmount?: string; surcharges?: Array<{ code: string; name: string; amount: string }> } {
    const first = detail.ratedShipmentDetails?.[0];
    if (!first) return {};

    // Base charge: try shipmentRateDetail first, then top-level field.
    let baseAmount: string | undefined;
    if (first.shipmentRateDetail?.totalBaseCharge) {
      baseAmount = String(first.shipmentRateDetail.totalBaseCharge.amount);
    } else if (typeof first.totalBaseCharge === 'number') {
      baseAmount = String(first.totalBaseCharge);
    } else if (first.totalBaseCharge && typeof first.totalBaseCharge === 'object') {
      baseAmount = String(first.totalBaseCharge.amount);
    }

    // Surcharges: prefer the itemized list from shipmentRateDetail.surCharges
    // (FedEx's canonical location); fall back to detail.surcharges.
    const raw = first.shipmentRateDetail?.surCharges ?? first.surcharges ?? [];
    const surcharges = raw
      .filter((s) => typeof s.amount === 'number' && s.amount !== 0)
      .map((s) => ({
        code: (s.surchargeType ?? 'UNKNOWN').toUpperCase(),
        name: s.description ?? s.surchargeType ?? 'Surcharge',
        amount: String(s.amount),
      }));

    return {
      baseAmount,
      surcharges: surcharges.length > 0 ? surcharges : undefined,
    };
  }

  private extractTransitDays(detail: FedexRateResponse['output']['rateReplyDetails'][number]): number | undefined {
    const op = detail.operationalDetail;
    if (!op) return undefined;
    if (typeof op.commitDays === 'number') return op.commitDays;
    if (typeof op.transitTime === 'string') {
      const m: Record<string, number> = {
        ONE_DAY: 1,
        TWO_DAYS: 2,
        THREE_DAYS: 3,
        FOUR_DAYS: 4,
        FIVE_DAYS: 5,
        SIX_DAYS: 6,
        SEVEN_DAYS: 7,
      };
      return m[op.transitTime];
    }
    return undefined;
  }

  async rate(request: RateRequest): Promise<RateResult[]> {
    const creds = this.requireCredentials(request.account);
    const token = await this.getAccessToken(request.account);

    const res = await this.http.post<FedexRateResponse>(
      '/rate/v1/rates/quotes',
      this.buildBody(request, creds),
      {
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
      },
    );

    const details = res.data.output?.rateReplyDetails ?? [];
    const results: RateResult[] = [];
    for (const detail of details) {
      const money = this.extractAmount(detail);
      if (!money) {
        this.logger.debug(`FedEx skipped service ${detail.serviceType} — no rate`);
        continue;
      }
      const breakdown = this.extractBreakdown(detail);
      results.push({
        carrier: 'fedex',
        carrierAccountId: request.account.id,
        serviceCode: detail.serviceType,
        rateAmount: money.amount,
        currency: money.currency,
        deliveryDays: this.extractTransitDays(detail),
        baseAmount: breakdown.baseAmount,
        surcharges: breakdown.surcharges,
        raw: detail as unknown as Record<string, unknown>,
      });
    }
    return results;
  }

  private mapShipmentParty(address: Address): FedexShipmentParty {
    return {
      contact: {
        personName: address.name,
        phoneNumber: address.phone,
        emailAddress: address.email,
      },
      address: {
        streetLines: [address.street1, address.street2].filter(
          (s): s is string => Boolean(s),
        ),
        city: address.city,
        stateOrProvinceCode: address.state,
        postalCode: address.postalCode,
        countryCode: address.country,
      },
    };
  }

  private mapImageType(format?: LabelFormat): 'PDF' | 'PNG' | 'ZPLII' {
    if (format === 'PDF') return 'PDF';
    if (format === 'PNG') return 'PNG';
    return 'ZPLII';
  }

  async createShipment(request: CreateShipmentRequest): Promise<CreateShipmentResult> {
    const creds = this.requireCredentials(request.account);
    const token = await this.getAccessToken(request.account);

    const body: FedexShipmentRequest = {
      labelResponseOptions: 'LABEL',
      accountNumber: { value: creds.accountNumber },
      requestedShipment: {
        shipper: this.mapShipmentParty(request.fromAddress),
        recipients: [this.mapShipmentParty(request.toAddress)],
        serviceType: request.serviceCode,
        packagingType: 'YOUR_PACKAGING',
        pickupType: 'DROPOFF_AT_FEDEX_LOCATION',
        shippingChargesPayment: { paymentType: 'SENDER' },
        labelSpecification: {
          imageType: this.mapImageType(request.labelFormat),
          labelStockType: 'STOCK_4X6',
        },
        requestedPackageLineItems: [
          {
            weight: { units: 'LB', value: request.parcel.weightLb },
            dimensions: {
              length: request.parcel.lengthIn,
              width: request.parcel.widthIn,
              height: request.parcel.heightIn,
              units: 'IN',
            },
          },
        ],
      },
    };

    const res = await this.http.post<FedexShipmentResponse>(
      '/ship/v1/shipments',
      body,
      {
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
          'x-customer-transaction-id': `neotms-${Date.now()}`,
        },
      },
    );

    const tx = res.data.output?.transactionShipments?.[0];
    const piece = tx?.pieceResponses?.[0];
    const doc = piece?.packageDocuments?.[0];

    if (!doc?.encodedLabel && !doc?.url) {
      throw new ServiceUnavailableException(
        'FedEx ship 响应缺少 encodedLabel 与 url，无法返回标签',
      );
    }

    let labelData: Buffer | undefined;
    if (doc?.encodedLabel) {
      // Guard against runaway memory if FedEx returns an oversized payload.
      // Base64 expands ~4/3, so cap on the encoded length is a conservative proxy.
      if (doc.encodedLabel.length > Math.ceil((MAX_LABEL_BYTES * 4) / 3)) {
        throw new ServiceUnavailableException(
          `FedEx 标签字节超过 ${MAX_LABEL_BYTES} 上限（encoded len=${doc.encodedLabel.length}），拒绝加载`,
        );
      }
      labelData = Buffer.from(doc.encodedLabel, 'base64');
    }

    return {
      trackingNo:
        piece?.trackingNumber ?? tx?.masterTrackingNumber ?? 'UNKNOWN',
      labelFormat: (request.labelFormat ?? 'ZPL') as LabelFormat,
      labelData,
      labelUrl: doc?.url,
      raw: res.data as unknown as Record<string, unknown>,
    };
  }

  private formatScanLocation(loc?: FedexScanEvent['scanLocation']): string | undefined {
    if (!loc) return undefined;
    const parts = [loc.city, loc.stateOrProvinceCode, loc.countryCode].filter(Boolean);
    return parts.length ? parts.join(', ') : undefined;
  }

  async track(request: TrackRequest): Promise<TrackingEventDto[]> {
    this.requireCredentials(request.account);
    const token = await this.getAccessToken(request.account);

    const body: FedexTrackRequestBody = {
      includeDetailedScans: true,
      trackingInfo: [{ trackingNumberInfo: { trackingNumber: request.trackingNo } }],
    };

    const res = await this.http.post<FedexTrackResponse>(
      '/track/v1/trackingnumbers',
      body,
      {
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
          'x-locale': 'en_US',
        },
      },
    );

    const result = res.data.output?.completeTrackResults?.[0]?.trackResults?.[0];
    if (!result) return [];

    const events: TrackingEventDto[] = [];
    const scans = result.scanEvents ?? [];
    for (const scan of scans) {
      events.push({
        eventCode: scan.eventType ?? scan.eventDescription ?? 'UNKNOWN',
        description: scan.eventDescription ?? scan.eventType ?? '',
        location: this.formatScanLocation(scan.scanLocation),
        eventAt: scan.date ? new Date(scan.date) : new Date(),
        raw: scan as unknown as Record<string, unknown>,
      });
    }

    // If no detailed scans returned, surface latestStatusDetail as a single event
    // so callers see at least the current status.
    if (events.length === 0 && result.latestStatusDetail) {
      const s = result.latestStatusDetail;
      events.push({
        eventCode: s.code ?? s.derivedCode ?? 'UNKNOWN',
        description: s.description ?? '',
        location: this.formatScanLocation(s.scanLocation),
        eventAt: new Date(),
        raw: s as unknown as Record<string, unknown>,
      });
    }

    return events;
  }

  async voidShipment(_request: VoidRequest): Promise<VoidResult> {
    throw new NotImplementedException('FedEx voidShipment — scheduled for Week 3');
  }
}
