import {
  Injectable,
  Logger,
  NotImplementedException,
  ServiceUnavailableException,
} from '@nestjs/common';
import axios, { AxiosInstance } from 'axios';
import { AccountsService } from '../../accounts/accounts.service';
import { CarrierAccount, CarrierCode } from '../../accounts/entities/carrier-account.entity';
import { UspsCredentials, isUspsCredentials } from '../../../common/types/carrier-credentials.types';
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
  USPS_DEFAULT_ACCOUNT_TYPE,
  USPS_DEFAULT_DESTINATION_ENTRY_FACILITY_TYPE,
  USPS_DEFAULT_MAIL_CLASSES,
  USPS_DEFAULT_PRICE_TYPE,
  USPS_DEFAULT_PROCESSING_CATEGORY,
  USPS_DEFAULT_RATE_INDICATOR,
  USPS_FALLBACK_PRICE_TYPE,
  USPS_KNOWN_MAIL_CLASSES,
} from './usps.constants';
import {
  UspsAccountMetadata,
  UspsBaseRatesRequest,
  UspsBaseRatesResponse,
  UspsTokenResponse,
} from './usps.types';

const DEFAULT_TIMEOUT_MS = 8000;

interface ResolvedPricingConfig {
  priceType: 'COMMERCIAL' | 'RETAIL';
  rateIndicator: string;
  processingCategory: string;
  destinationEntryFacilityType: string;
  accountType?: string;
  accountNumber?: string;
  mailingDate?: string;
}

@Injectable()
export class UspsAdapter implements CarrierAdapter {
  readonly code: CarrierCode = 'usps';
  private readonly logger = new Logger(UspsAdapter.name);
  private readonly http: AxiosInstance;

  constructor(
    private readonly accountsService: AccountsService,
    private readonly tokenCache: OAuth2TokenCache,
    private readonly errorMapper: CarrierErrorMapper,
  ) {
    const baseURL = process.env.USPS_API_BASE ?? 'https://apis.usps.com';
    const timeout = Number(process.env.CARRIER_HTTP_TIMEOUT_MS ?? DEFAULT_TIMEOUT_MS);
    this.http = axios.create({ baseURL, timeout });

    // Tighter USPS extractor: match specific OAuth2/known error code tokens rather than any
    // substring containing "auth" (which would wrongly flag "authentication succeeded" etc.)
    const AUTH_CODES = /\b(invalid_client|unauthorized|forbidden|authentication[_ ]?failed|invalid[_ ]?grant|invalid[_ ]?token)\b/i;
    const INVALID_CODES = /\b(bad[_ ]?request|validation[_ ]?error|invalid[_ ]?(request|input|parameter|zip|address)|missing[_ ]?(field|parameter|required))\b/i;
    const UNAVAILABLE_CODES = /\b(service[_ ]?unavailable|server[_ ]?error|gateway[_ ]?(timeout|error)|too[_ ]?many[_ ]?requests)\b/i;

    this.errorMapper.register('usps', (err) => {
      const data = (err as { response?: { data?: unknown } })?.response?.data as
        | {
            errors?: Array<{ code?: string; message?: string }>;
            error?: string;
            error_description?: string;
            message?: string;
          }
        | undefined;
      if (!data) return null;
      const first = data.errors?.[0];
      const code = String(first?.code ?? data.error ?? '');
      const msg = first?.message ?? data.error_description ?? data.message ?? code ?? '';
      if (!code && !msg) return null;
      const blob = `${code} ${msg}`;
      if (AUTH_CODES.test(blob)) {
        return { errorCode: CarrierErrorCode.AUTH, errorMessage: msg || code };
      }
      if (INVALID_CODES.test(blob)) {
        return { errorCode: CarrierErrorCode.INVALID_REQUEST, errorMessage: msg || code };
      }
      if (UNAVAILABLE_CODES.test(blob)) {
        return { errorCode: CarrierErrorCode.SERVICE_UNAVAILABLE, errorMessage: msg || code };
      }
      return { errorCode: CarrierErrorCode.UNKNOWN, errorMessage: msg || code };
    });
  }

  private requireCredentials(account: CarrierAccount): UspsCredentials {
    const creds = this.accountsService.decryptCredentials<unknown>(account);
    if (!creds || !isUspsCredentials(creds)) {
      throw new ServiceUnavailableException(
        `USPS 账号 ${account.id} 凭据缺失或格式错误（期望 {clientId, clientSecret, accountNumber?}）`,
      );
    }
    return creds;
  }

  private tokenCacheKey(account: CarrierAccount): string {
    return `usps:${account.id}`;
  }

  private async getAccessToken(account: CarrierAccount): Promise<string> {
    const creds = this.requireCredentials(account);
    return this.tokenCache.getOrLoad(this.tokenCacheKey(account), async () => {
      const body = {
        grant_type: 'client_credentials',
        client_id: creds.clientId,
        client_secret: creds.clientSecret,
      };
      const res = await this.http.post<UspsTokenResponse>('/oauth2/v3/token', body, {
        headers: { 'Content-Type': 'application/json' },
      });
      return { token: res.data.access_token, expiresInSeconds: res.data.expires_in };
    });
  }

  private resolvePricingConfig(
    creds: UspsCredentials,
    account: CarrierAccount,
  ): ResolvedPricingConfig {
    const md = (account.metadata ?? {}) as { usps?: UspsAccountMetadata };
    const overrides = md.usps ?? {};

    const hasAccountNumber = Boolean(creds.accountNumber);
    const requestedPriceType = overrides.priceType ?? USPS_DEFAULT_PRICE_TYPE;

    // If the EPS account number is missing we cannot request COMMERCIAL pricing;
    // fall back to RETAIL and skip accountType/accountNumber in the request body.
    const priceType: 'COMMERCIAL' | 'RETAIL' = hasAccountNumber
      ? requestedPriceType
      : USPS_FALLBACK_PRICE_TYPE;

    if (!hasAccountNumber && requestedPriceType === 'COMMERCIAL') {
      this.logger.warn(
        `USPS 账号 ${account.id} 缺 accountNumber，从 COMMERCIAL 降级到 RETAIL`,
      );
    }

    // mailingDate is a required field on /base-rates/search; fall back to today (UTC)
    // so the default happy path doesn't trigger HTTP 400 from USPS.
    const mailingDate = overrides.mailingDate ?? new Date().toISOString().slice(0, 10);

    return {
      priceType,
      rateIndicator: overrides.rateIndicator ?? USPS_DEFAULT_RATE_INDICATOR,
      processingCategory: overrides.processingCategory ?? USPS_DEFAULT_PROCESSING_CATEGORY,
      destinationEntryFacilityType:
        overrides.destinationEntryFacilityType ??
        USPS_DEFAULT_DESTINATION_ENTRY_FACILITY_TYPE,
      accountType: hasAccountNumber ? overrides.accountType ?? USPS_DEFAULT_ACCOUNT_TYPE : undefined,
      accountNumber: hasAccountNumber ? creds.accountNumber : undefined,
      mailingDate,
    };
  }

  /**
   * Normalize a caller-provided serviceCode (e.g. "priority_mail", "Priority-Mail")
   * to USPS canonical mailClass ("PRIORITY_MAIL"). Non-matching input falls back
   * to the full default set.
   */
  private resolveMailClasses(serviceCode?: string): string[] {
    if (serviceCode) {
      const normalized = serviceCode.trim().replace(/[-\s]+/g, '_').toUpperCase();
      if (USPS_KNOWN_MAIL_CLASSES.has(normalized)) {
        return [normalized];
      }
    }
    return [...USPS_DEFAULT_MAIL_CLASSES];
  }

  private buildBaseRatesBody(
    request: RateRequest,
    mailClass: string,
    cfg: ResolvedPricingConfig,
  ): UspsBaseRatesRequest {
    const body: UspsBaseRatesRequest = {
      originZIPCode: request.fromAddress.postalCode,
      destinationZIPCode: request.toAddress.postalCode,
      weight: request.parcel.weightLb,
      length: request.parcel.lengthIn,
      width: request.parcel.widthIn,
      height: request.parcel.heightIn,
      mailClass,
      processingCategory: cfg.processingCategory,
      destinationEntryFacilityType: cfg.destinationEntryFacilityType,
      rateIndicator: cfg.rateIndicator,
      priceType: cfg.priceType,
      mailingDate: cfg.mailingDate,
    };
    if (cfg.accountType && cfg.accountNumber) {
      body.accountType = cfg.accountType;
      body.accountNumber = cfg.accountNumber;
    }
    return body;
  }

  private mapRateItem(
    request: RateRequest,
    mailClass: string,
    cfg: ResolvedPricingConfig,
    response: UspsBaseRatesResponse,
  ): RateResult[] {
    const items = response.rates ?? [];
    if (items.length === 0) {
      this.logger.warn(
        `USPS returned empty rates[] for mailClass=${mailClass} account=${request.account.id}`,
      );
      return [];
    }
    if (items.length > 1) {
      this.logger.debug(
        `USPS returned ${items.length} rate variants for mailClass=${mailClass}; keeping first`,
      );
    }
    // Take only the first rate — /base-rates/search is a single-mailClass query,
    // multiple entries usually represent alternate SKUs/priceTypes we don't surface.
    const item = items[0];
    if (typeof item.price !== 'number' || !Number.isFinite(item.price)) return [];
    return [
      {
        carrier: 'usps',
        carrierAccountId: request.account.id,
        serviceCode: item.mailClass ?? mailClass,
        rateAmount: item.price.toFixed(2),
        currency: 'USD',
        raw: {
          ...item,
          _requestedPriceType: cfg.priceType,
          _accountType: cfg.accountType ?? null,
        } as unknown as Record<string, unknown>,
      },
    ];
  }

  /**
   * When every mailClass fails, pick the most informative failure to surface upstream.
   * Priority: AUTH > TIMEOUT > 5xx > 4xx > unknown. This ensures /tms/rates shows
   * "carrier auth failed" rather than a noisy 400.
   */
  private pickPrimaryFailure(failures: unknown[]): unknown {
    if (failures.length === 0) return new Error('USPS rate: no failures captured');
    const score = (err: unknown): number => {
      const status = (err as { response?: { status?: number } })?.response?.status;
      const code = (err as { code?: string })?.code;
      if (status === 401 || status === 403) return 5;
      if (code === 'ECONNABORTED' || code === 'ETIMEDOUT') return 4;
      if (typeof status === 'number' && status >= 500) return 3;
      if (typeof status === 'number' && status >= 400) return 2;
      return 1;
    };
    return failures.slice().sort((a, b) => score(b) - score(a))[0];
  }

  async rate(request: RateRequest): Promise<RateResult[]> {
    const creds = this.requireCredentials(request.account);
    const cfg = this.resolvePricingConfig(creds, request.account);
    const mailClasses = this.resolveMailClasses(request.serviceCode);
    const token = await this.getAccessToken(request.account);

    const outcomes = await Promise.allSettled(
      mailClasses.map(async (mailClass) => {
        const body = this.buildBaseRatesBody(request, mailClass, cfg);
        const res = await this.http.post<UspsBaseRatesResponse>(
          '/prices/v3/base-rates/search',
          body,
          {
            headers: {
              Authorization: `Bearer ${token}`,
              'Content-Type': 'application/json',
            },
          },
        );
        return this.mapRateItem(request, mailClass, cfg, res.data);
      }),
    );

    const results: RateResult[] = [];
    const failures: unknown[] = [];
    outcomes.forEach((o, idx) => {
      if (o.status === 'fulfilled') {
        results.push(...o.value);
      } else {
        this.logger.debug(
          `USPS mailClass=${mailClasses[idx]} failed: ${
            (o.reason as { message?: string })?.message ?? String(o.reason)
          }`,
        );
        failures.push(o.reason);
      }
    });

    // Only escalate if every mailClass failed — otherwise return the partial set.
    if (results.length === 0 && failures.length > 0) {
      throw this.pickPrimaryFailure(failures);
    }
    return results;
  }

  async createShipment(_request: CreateShipmentRequest): Promise<CreateShipmentResult> {
    throw new NotImplementedException('USPS createShipment — scheduled for Week 4');
  }

  async track(_request: TrackRequest): Promise<TrackingEventDto[]> {
    throw new NotImplementedException('USPS track — scheduled for Week 4');
  }

  async voidShipment(_request: VoidRequest): Promise<VoidResult> {
    throw new NotImplementedException('USPS voidShipment — scheduled for Week 4');
  }
}
