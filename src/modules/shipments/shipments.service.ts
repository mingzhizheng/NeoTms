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
import { Shipment } from './entities/shipment.entity';
import { ShipmentQuote } from './entities/shipment-quote.entity';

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
  ) {}

  private async resolveAccount(
    carrier: CarrierCode,
    carrierAccountId?: string,
  ): Promise<CarrierAccount> {
    if (carrierAccountId) {
      const all = await this.accountsService.findAll();
      const found = all.find(
        (a) => a.id === carrierAccountId && a.carrier === carrier && a.isActive,
      );
      if (!found) {
        throw new BadRequestException(`承运商账号 ${carrierAccountId} 不存在或不可用`);
      }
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
      externalSystem: dto.externalSystem ?? 'ycwus',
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
}
