import {
  BadRequestException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { AccountsService } from '../accounts/accounts.service';
import { CarrierAccount, CarrierCode } from '../accounts/entities/carrier-account.entity';
import { CarrierRegistry } from '../carriers/carrier-registry.service';
import { TrackingEvent } from '../tracking/entities/tracking-event.entity';
import { CreateShipmentBodyDto } from './dto/create-shipment.dto';
import { RateShopDto } from './dto/rate-shop.dto';
import {
  RatesDto,
  RatesErrorEntry,
  RatesResponse,
  RatesResponseRate,
} from './dto/rates.dto';
import { Shipment } from './entities/shipment.entity';
import { ShipmentQuote } from './entities/shipment-quote.entity';
import { CarrierErrorMapper } from '../carriers/carrier-error.mapper';
import { CarrierErrorCode } from '../../common/types/carrier-error.types';
import { RateCacheService } from '../rate-cache/rate-cache.service';
import { UspsAdapter } from '../carriers/usps/usps.adapter';
import {
  AddressValidationStatus,
  ValidateAddressDto,
  ValidateAddressResponse,
} from './dto/validate-address.dto';
import { applyStrategy } from './rate-strategy';
import { WebhooksService } from '../webhooks/webhooks.service';

@Injectable()
export class ShipmentsService {
  private readonly logger = new Logger(ShipmentsService.name);

  constructor(
    @InjectRepository(Shipment)
    private readonly shipmentRepo: Repository<Shipment>,
    @InjectRepository(ShipmentQuote)
    private readonly quoteRepo: Repository<ShipmentQuote>,
    @InjectRepository(TrackingEvent)
    private readonly trackingRepo: Repository<TrackingEvent>,
    private readonly accountsService: AccountsService,
    private readonly carrierRegistry: CarrierRegistry,
    private readonly errorMapper: CarrierErrorMapper,
    private readonly webhooks: WebhooksService,
    private readonly rateCache: RateCacheService,
  ) {}

  private async resolveAccount(
    carrier: CarrierCode,
    carrierAccountId?: string,
  ): Promise<CarrierAccount> {
    if (carrierAccountId) {
      const entity = await this.accountsService.findEntityById(carrierAccountId);
      if (!entity || entity.carrier !== carrier || !entity.isActive) {
        throw new BadRequestException(`承运商账号 ${carrierAccountId} 不存在或不可用`);
      }
      return entity;
    }
    const active = await this.accountsService.findActiveByCarrier(carrier);
    if (!active) {
      throw new BadRequestException(`承运商 ${carrier} 无可用账号，请先在 /accounts 创建`);
    }
    return active;
  }

  async rateShop(dto: RateShopDto) {
    const account = await this.resolveAccount(dto.carrier, dto.carrierAccountId);
    const adapter = this.carrierRegistry.get(dto.carrier);

    const results = await adapter.rate({
      account,
      serviceCode: dto.serviceCode,
      parcel: dto.parcel,
      fromAddress: dto.fromAddress,
      toAddress: dto.toAddress,
    });

    const filtered = dto.serviceCode
      ? results.filter((r) => r.serviceCode.toLowerCase() === dto.serviceCode!.toLowerCase())
      : results;

    await this.quoteRepo.save(
      filtered.map((r) =>
        this.quoteRepo.create({
          shipmentId: null,
          carrier: r.carrier,
          serviceCode: r.serviceCode,
          rateAmount: r.rateAmount,
          currency: r.currency,
          deliveryDays: r.deliveryDays ?? null,
          rawPayload: r.raw,
        }),
      ),
    );

    return filtered.map((r) => ({
      carrier: r.carrier,
      serviceCode: r.serviceCode,
      rateAmount: r.rateAmount,
      currency: r.currency,
      deliveryDays: r.deliveryDays,
    }));
  }

  async ratesMulti(dto: RatesDto): Promise<RatesResponse> {
    const targetCarriers = dto.carriers?.length
      ? dto.carriers
      : this.carrierRegistry.listImplemented();
    const strategy = dto.strategy ?? 'cheapest';

    type Job = { carrier: CarrierCode; account: CarrierAccount; cacheKey: string };
    const jobs: Job[] = [];
    const errors: RatesErrorEntry[] = [];

    const accountBuckets = await Promise.all(
      targetCarriers.map(async (carrier) => ({
        carrier,
        accounts: await this.accountsService.findAllActiveByCarrier(carrier),
      })),
    );

    for (const { carrier, accounts } of accountBuckets) {
      if (accounts.length === 0) {
        errors.push({
          carrier,
          errorCode: 'NO_ACCOUNT',
          errorMessage: `承运商 ${carrier} 无可用账号`,
        });
        continue;
      }
      for (const account of accounts) {
        const cacheKey = this.rateCache.buildKey({
          carrierAccountId: account.id,
          parcel: dto.parcel,
          fromAddress: dto.fromAddress,
          toAddress: dto.toAddress,
        });
        jobs.push({ carrier, account, cacheKey });
      }
    }

    // Pass 1: consult the cache (unless noCache). Jobs that miss or opted-out
    // fall through to the live fetch pass.
    const rates: RatesResponseRate[] = [];
    let cacheHits = 0;
    const jobsToFetch: Job[] = [];

    if (dto.noCache) {
      jobsToFetch.push(...jobs);
    } else {
      for (const job of jobs) {
        const hit = await this.rateCache.get(job.cacheKey);
        if (hit) {
          cacheHits++;
          for (const r of hit.rates) {
            rates.push({
              carrier: r.carrier,
              carrierAccountId: r.carrierAccountId,
              serviceCode: r.serviceCode,
              rateAmount: r.rateAmount,
              currency: r.currency,
              deliveryDays: r.deliveryDays,
              baseAmount: r.baseAmount,
              surcharges: r.surcharges,
            });
          }
        } else {
          jobsToFetch.push(job);
        }
      }
    }

    // Pass 2: live fetch the misses in parallel.
    const outcomes = await Promise.allSettled(
      jobsToFetch.map(({ carrier, account }) =>
        this.carrierRegistry
          .get(carrier)
          .rate({
            account,
            parcel: dto.parcel,
            fromAddress: dto.fromAddress,
            toAddress: dto.toAddress,
          })
          .then((results) => ({ carrier, account, results })),
      ),
    );

    outcomes.forEach((outcome, idx) => {
      const { carrier, account, cacheKey } = jobsToFetch[idx];
      if (outcome.status !== 'fulfilled') {
        const mapped = this.errorMapper.map(carrier, outcome.reason);
        errors.push({
          carrier,
          carrierAccountId: account.id,
          errorCode: mapped.errorCode,
          errorMessage: mapped.errorMessage,
        });
        this.logger.warn(
          `ratesMulti: carrier=${carrier} account=${account.id} failed: ${mapped.errorCode} — ${mapped.errorMessage}`,
        );
        return;
      }

      const freshRates: RatesResponseRate[] = [];
      for (const r of outcome.value.results) {
        const numeric = Number(r.rateAmount);
        if (!Number.isFinite(numeric) || numeric < 0) {
          errors.push({
            carrier,
            carrierAccountId: r.carrierAccountId ?? account.id,
            errorCode: CarrierErrorCode.INVALID_REQUEST,
            errorMessage: `承运商返回无效报价 rateAmount=${JSON.stringify(r.rateAmount)} service=${r.serviceCode}`,
          });
          continue;
        }
        freshRates.push({
          carrier: r.carrier,
          carrierAccountId: r.carrierAccountId ?? account.id,
          serviceCode: r.serviceCode,
          rateAmount: r.rateAmount,
          currency: r.currency,
          deliveryDays: r.deliveryDays,
          baseAmount: r.baseAmount,
          surcharges: r.surcharges,
        });
      }
      rates.push(...freshRates);

      // Warm the cache for this job's bucket (best-effort; don't block response).
      if (freshRates.length > 0) {
        this.rateCache
          .set(cacheKey, carrier, account.id, freshRates)
          .catch((err) =>
            this.logger.warn(
              `rateCache.set failed for ${cacheKey.slice(0, 12)}…: ${err?.message ?? err}`,
            ),
          );
      }
    });

    const sorted = applyStrategy(rates, {
      strategy,
      maxTransitDays: dto.maxTransitDays,
      excludeServices: dto.excludeServices,
      preferredCarrier: dto.preferredCarrier,
      weights: dto.weights,
      // reliabilityProvider wired in a future week when on-time tracking exists
    });

    await this.quoteRepo.save(
      sorted.map((r) =>
        this.quoteRepo.create({
          shipmentId: null,
          carrier: r.carrier,
          serviceCode: r.serviceCode,
          rateAmount: r.rateAmount,
          currency: r.currency,
          deliveryDays: r.deliveryDays ?? null,
          rawPayload: r as unknown as Record<string, unknown>,
        }),
      ),
    );

    return {
      rates: sorted,
      errors,
      strategy,
      cache: {
        hits: cacheHits,
        misses: jobsToFetch.length,
        total: jobs.length,
      },
    };
  }

  async createShipment(dto: CreateShipmentBodyDto) {
    const account = await this.resolveAccount(dto.carrier, dto.carrierAccountId);
    const adapter = this.carrierRegistry.get(dto.carrier);

    const result = await adapter.createShipment({
      account,
      serviceCode: dto.serviceCode,
      parcel: dto.parcel,
      fromAddress: dto.fromAddress,
      toAddress: dto.toAddress,
      labelFormat: dto.labelFormat ?? 'ZPL',
    });

    const entity = this.shipmentRepo.create({
      externalOrderId: dto.externalOrderId ?? null,
      externalSystem: dto.externalSystem ?? 'external',
      carrier: dto.carrier,
      serviceCode: dto.serviceCode,
      carrierAccountId: account.id,
      trackingNo: result.trackingNo,
      labelFormat: result.labelFormat,
      labelData: result.labelData ?? null,
      labelUrl: result.labelUrl ?? null,
      parcel: dto.parcel,
      fromAddress: dto.fromAddress,
      toAddress: dto.toAddress,
      rateAmount: result.rateAmount ?? null,
      currency: result.currency ?? 'USD',
      status: 'created',
      carrierResponse: result.raw,
    });
    const saved = await this.shipmentRepo.save(entity);

    this.logger.log(`Shipment ${saved.id} created via ${dto.carrier}, tracking=${result.trackingNo}`);

    // Fire shipment.created webhook (fire-and-forget; delivery loop handles retries)
    this.webhooks
      .emit('shipment.created', {
        shipmentId: saved.id,
        carrier: saved.carrier,
        serviceCode: saved.serviceCode,
        trackingNo: saved.trackingNo,
        externalOrderId: saved.externalOrderId,
        externalSystem: saved.externalSystem,
        rateAmount: saved.rateAmount,
        currency: saved.currency,
      })
      .catch((err) =>
        this.logger.warn(`webhook emit shipment.created failed: ${err?.message ?? err}`),
      );

    return {
      id: saved.id,
      trackingNo: saved.trackingNo,
      carrier: saved.carrier,
      serviceCode: saved.serviceCode,
      labelFormat: saved.labelFormat,
      labelUrl: saved.labelUrl,
      rateAmount: saved.rateAmount,
      currency: saved.currency,
      status: saved.status,
      createdAt: saved.createdAt,
    };
  }

  async track(trackingNo: string) {
    const shipment = await this.shipmentRepo.findOne({ where: { trackingNo } });
    if (!shipment) throw new NotFoundException(`tracking ${trackingNo} 不存在`);

    const account = await this.accountsService.findActiveByCarrier(shipment.carrier);
    if (!account) throw new BadRequestException(`承运商 ${shipment.carrier} 无可用账号`);

    const adapter = this.carrierRegistry.get(shipment.carrier);
    const events = await adapter.track({ account, trackingNo });

    if (events.length > 0) {
      await this.trackingRepo.save(
        events.map((e) =>
          this.trackingRepo.create({
            shipmentId: shipment.id,
            eventCode: e.eventCode,
            description: e.description,
            location: e.location ?? null,
            eventAt: e.eventAt,
            rawPayload: e.raw ?? null,
          }),
        ),
      );

      this.webhooks
        .emit('tracking.updated', {
          shipmentId: shipment.id,
          trackingNo,
          carrier: shipment.carrier,
          events: events.map((e) => ({
            eventCode: e.eventCode,
            description: e.description,
            location: e.location,
            eventAt: e.eventAt,
          })),
        })
        .catch((err) =>
          this.logger.warn(`webhook emit tracking.updated failed: ${err?.message ?? err}`),
        );
    }

    return {
      trackingNo,
      shipmentId: shipment.id,
      status: shipment.status,
      events: events.map((e) => ({
        eventCode: e.eventCode,
        description: e.description,
        location: e.location,
        eventAt: e.eventAt,
      })),
    };
  }

  async voidShipment(trackingNo: string) {
    const shipment = await this.shipmentRepo.findOne({ where: { trackingNo } });
    if (!shipment) throw new NotFoundException(`tracking ${trackingNo} 不存在`);
    if (shipment.status === 'voided') {
      return { voided: true, voidedAt: shipment.voidedAt, alreadyVoided: true };
    }

    const account = await this.accountsService.findActiveByCarrier(shipment.carrier);
    if (!account) throw new BadRequestException(`承运商 ${shipment.carrier} 无可用账号`);

    const adapter = this.carrierRegistry.get(shipment.carrier);
    const result = await adapter.voidShipment({
      account,
      trackingNo,
      shipmentId: shipment.id,
    });

    shipment.status = 'voided';
    shipment.voidedAt = new Date();
    await this.shipmentRepo.save(shipment);

    return {
      voided: result.voided,
      voidedAt: shipment.voidedAt,
      refundAmount: result.refundAmount,
    };
  }

  /**
   * Returns label bytes + format for a shipment. Callers decide what to do
   * with them (serve to browser, forward to a printer via agent, etc.).
   * Raw bytes are authoritative; `labelUrl` on the entity may be stale for
   * carriers that return time-limited presigned URLs.
   */
  async getLabel(
    shipmentId: string,
  ): Promise<{ data: Buffer; format: string; carrier: string; trackingNo: string | null }> {
    const shipment = await this.shipmentRepo.findOne({ where: { id: shipmentId } });
    if (!shipment) throw new NotFoundException(`shipment ${shipmentId} 不存在`);
    if (!shipment.labelData) {
      throw new NotFoundException(`shipment ${shipmentId} 无可用 label 数据`);
    }
    return {
      data: shipment.labelData,
      format: shipment.labelFormat,
      carrier: shipment.carrier,
      trackingNo: shipment.trackingNo,
    };
  }

  async getShipment(shipmentId: string) {
    const shipment = await this.shipmentRepo.findOne({ where: { id: shipmentId } });
    if (!shipment) throw new NotFoundException(`shipment ${shipmentId} 不存在`);
    return shipment;
  }

  /**
   * USPS Domestic Addresses v3 — normalize + validate a US address and
   * classify the result into one of five deliverability buckets. Returns
   * the raw USPS metadata (DPVConfirmation, business/vacant flags) alongside
   * a normalized address and any corrections applied by USPS.
   */
  async validateAddress(dto: ValidateAddressDto): Promise<ValidateAddressResponse> {
    const account = await this.accountsService.findActiveByCarrier('usps');
    if (!account) {
      throw new BadRequestException('USPS 无可用账号，无法调用地址校验');
    }
    const adapter = this.carrierRegistry.get('usps') as unknown as UspsAdapter;
    const raw = await adapter.validateAddress(account, dto);

    const dpv = raw.additionalInfo?.DPVConfirmation;
    const corrections = raw.corrections ?? [];
    const warnings = raw.warnings ?? [];

    let status: AddressValidationStatus;
    if (dpv === 'Y' && corrections.length === 0) status = 'valid';
    else if (dpv === 'Y') status = 'valid_with_changes';
    else if (dpv === 'S' || dpv === 'D') status = 'missing_unit';
    else if (dpv === 'N') status = 'undeliverable';
    else status = 'unknown';

    return {
      status,
      normalized: {
        streetAddress: raw.address?.streetAddress,
        secondaryAddress: raw.address?.secondaryAddress,
        city: raw.address?.city,
        state: raw.address?.state,
        ZIPCode: raw.address?.ZIPCode,
        ZIPPlus4: raw.address?.ZIPPlus4,
        firm: raw.address?.firm,
      },
      metadata: {
        dpvConfirmation: dpv,
        isBusiness: raw.additionalInfo?.business === 'Y',
        isVacant: raw.additionalInfo?.vacant === 'Y',
        carrierRoute: raw.additionalInfo?.carrierRoute,
        deliveryPoint: raw.additionalInfo?.deliveryPoint,
      },
      corrections,
      warnings,
      carrier: 'usps',
    };
  }

  /**
   * Run N create-shipment requests in parallel with a concurrency cap.
   * Each item is independent — failure of one does not roll back others.
   * The returned `results[]` is index-aligned with the input.
   */
  async batchShip(
    items: CreateShipmentBodyDto[],
    concurrency: number,
  ): Promise<{
    total: number;
    successes: number;
    failures: number;
    results: Array<{
      index: number;
      externalOrderId?: string | null;
      success: boolean;
      shipmentId?: string;
      trackingNo?: string | null;
      carrier?: string;
      serviceCode?: string;
      rateAmount?: string | null;
      currency?: string;
      errorCode?: string;
      errorMessage?: string;
    }>;
  }> {
    const { concurrentMap } = await import('../../common/util/concurrent-map');

    const results = await concurrentMap(items, concurrency, async (item, idx) => {
      try {
        const created = await this.createShipment(item);
        return {
          index: idx,
          externalOrderId: item.externalOrderId,
          success: true,
          shipmentId: created.id,
          trackingNo: created.trackingNo,
          carrier: created.carrier,
          serviceCode: created.serviceCode,
          rateAmount: created.rateAmount,
          currency: created.currency,
        };
      } catch (err) {
        // Surface mapped carrier errors when we recognise the source carrier;
        // otherwise fall back to the generic message.
        const mapped =
          item.carrier && err instanceof Error
            ? this.errorMapper.map(item.carrier, err)
            : null;
        return {
          index: idx,
          externalOrderId: item.externalOrderId,
          success: false,
          carrier: item.carrier,
          serviceCode: item.serviceCode,
          errorCode: mapped?.errorCode ?? 'UNKNOWN',
          errorMessage:
            mapped?.errorMessage ?? (err instanceof Error ? err.message : String(err)),
        };
      }
    });

    const successes = results.filter((r) => r.success).length;
    return {
      total: items.length,
      successes,
      failures: results.length - successes,
      results,
    };
  }
}
