import {
  Injectable,
  Logger,
  NotImplementedException,
  ServiceUnavailableException,
} from '@nestjs/common';
import axios, { AxiosInstance } from 'axios';
import { AccountsService } from '../../accounts/accounts.service';
import { CarrierAccount, CarrierCode } from '../../accounts/entities/carrier-account.entity';
import { UpsCredentials, isUpsCredentials } from '../../../common/types/carrier-credentials.types';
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
  UpsRateRequestBody,
  UpsRateResponse,
  UpsRatedShipment,
  UpsTokenResponse,
} from './ups.types';

const DEFAULT_TIMEOUT_MS = 8000;

@Injectable()
export class UpsAdapter implements CarrierAdapter {
  readonly code: CarrierCode = 'ups';
  private readonly logger = new Logger(UpsAdapter.name);
  private readonly http: AxiosInstance;

  constructor(
    private readonly accountsService: AccountsService,
    private readonly tokenCache: OAuth2TokenCache,
    private readonly errorMapper: CarrierErrorMapper,
  ) {
    const baseURL = process.env.UPS_API_BASE ?? 'https://wwwcie.ups.com';
    const timeout = Number(process.env.CARRIER_HTTP_TIMEOUT_MS ?? DEFAULT_TIMEOUT_MS);
    this.http = axios.create({ baseURL, timeout });

    this.errorMapper.register('ups', (err) => {
      const payload = (err as {
        response?: { data?: { response?: { errors?: Array<{ code?: string; message?: string }> } } };
      })?.response?.data?.response?.errors?.[0];
      if (!payload?.code) return null;
      const code = payload.code;
      // UPS error codes: 250003 invalid access license, 10401 bad request, 9500000+ system
      if (code === '250003' || code.startsWith('2500')) {
        return { errorCode: CarrierErrorCode.AUTH, errorMessage: payload.message ?? 'UPS auth error' };
      }
      if (code.startsWith('104')) {
        return {
          errorCode: CarrierErrorCode.INVALID_REQUEST,
          errorMessage: payload.message ?? 'UPS validation error',
        };
      }
      if (code.startsWith('95')) {
        return {
          errorCode: CarrierErrorCode.SERVICE_UNAVAILABLE,
          errorMessage: payload.message ?? 'UPS unavailable',
        };
      }
      return { errorCode: CarrierErrorCode.UNKNOWN, errorMessage: payload.message ?? code };
    });
  }

  private requireCredentials(account: CarrierAccount): UpsCredentials {
    const creds = this.accountsService.decryptCredentials<unknown>(account);
    if (!creds || !isUpsCredentials(creds)) {
      throw new ServiceUnavailableException(
        `UPS 账号 ${account.id} 凭据缺失或格式错误（期望 {clientId, clientSecret}）`,
      );
    }
    return creds;
  }

  private tokenCacheKey(account: CarrierAccount): string {
    return `ups:${account.id}`;
  }

  private async getAccessToken(account: CarrierAccount): Promise<string> {
    const creds = this.requireCredentials(account);
    return this.tokenCache.getOrLoad(this.tokenCacheKey(account), async () => {
      const basic = Buffer.from(`${creds.clientId}:${creds.clientSecret}`).toString('base64');
      const body = new URLSearchParams({ grant_type: 'client_credentials' });
      const res = await this.http.post<UpsTokenResponse>(
        '/security/v1/oauth/token',
        body.toString(),
        {
          headers: {
            Authorization: `Basic ${basic}`,
            'Content-Type': 'application/x-www-form-urlencoded',
          },
        },
      );
      const expiresIn = Number(res.data.expires_in ?? 14400);
      return { token: res.data.access_token, expiresInSeconds: expiresIn };
    });
  }

  private buildBody(request: RateRequest, creds: UpsCredentials): UpsRateRequestBody {
    const shipperNumber = creds.accountNumber;
    return {
      RateRequest: {
        Request: { TransactionReference: { CustomerContext: `neotms-${request.account.id}` } },
        Shipment: {
          Shipper: {
            Name: request.fromAddress.name ?? 'Shipper',
            ShipperNumber: shipperNumber,
            Address: {
              AddressLine: request.fromAddress.street1,
              City: request.fromAddress.city,
              StateProvinceCode: request.fromAddress.state,
              PostalCode: request.fromAddress.postalCode,
              CountryCode: request.fromAddress.country,
            },
          },
          ShipTo: {
            Name: request.toAddress.name ?? 'Recipient',
            Address: {
              AddressLine: request.toAddress.street1,
              City: request.toAddress.city,
              StateProvinceCode: request.toAddress.state,
              PostalCode: request.toAddress.postalCode,
              CountryCode: request.toAddress.country,
            },
          },
          Package: {
            PackagingType: { Code: '02', Description: 'Customer Supplied Package' },
            Dimensions: {
              UnitOfMeasurement: { Code: 'IN' },
              Length: String(request.parcel.lengthIn),
              Width: String(request.parcel.widthIn),
              Height: String(request.parcel.heightIn),
            },
            PackageWeight: {
              UnitOfMeasurement: { Code: 'LBS' },
              Weight: String(request.parcel.weightLb),
            },
          },
        },
      },
    };
  }

  private asArray(v: UpsRatedShipment | UpsRatedShipment[]): UpsRatedShipment[] {
    return Array.isArray(v) ? v : [v];
  }

  async rate(request: RateRequest): Promise<RateResult[]> {
    const creds = this.requireCredentials(request.account);
    const token = await this.getAccessToken(request.account);

    const res = await this.http.post<UpsRateResponse>(
      '/api/rating/v2409/Shop',
      this.buildBody(request, creds),
      {
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
          transId: `neotms-${Date.now()}`,
          transactionSrc: 'neotms',
        },
      },
    );

    const rated = this.asArray(res.data.RateResponse?.RatedShipment ?? []);
    const results: RateResult[] = [];
    for (const shipment of rated) {
      const charges = shipment.TotalCharges;
      if (!charges?.MonetaryValue) {
        this.logger.debug(`UPS skipped service ${shipment.Service?.Code} — no charges`);
        continue;
      }
      const transit = shipment.GuaranteedDelivery?.BusinessDaysInTransit;
      results.push({
        carrier: 'ups',
        carrierAccountId: request.account.id,
        serviceCode: shipment.Service?.Code ?? 'UNKNOWN',
        rateAmount: charges.MonetaryValue,
        currency: charges.CurrencyCode,
        deliveryDays: transit ? Number(transit) : undefined,
        raw: shipment as unknown as Record<string, unknown>,
      });
    }
    return results;
  }

  async createShipment(_request: CreateShipmentRequest): Promise<CreateShipmentResult> {
    throw new NotImplementedException('UPS createShipment — scheduled for Week 3');
  }

  async track(_request: TrackRequest): Promise<TrackingEventDto[]> {
    throw new NotImplementedException('UPS track — scheduled for Week 3');
  }

  async voidShipment(_request: VoidRequest): Promise<VoidResult> {
    throw new NotImplementedException('UPS voidShipment — scheduled for Week 3');
  }
}
