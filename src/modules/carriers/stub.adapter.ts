import { NotImplementedException, ServiceUnavailableException } from '@nestjs/common';
import { CarrierCode } from '../accounts/entities/carrier-account.entity';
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
} from './carrier.interface';

/**
 * 占位适配器 — Phase 1 暂未落地 FedEx/UPS/USPS 真连接，
 * 但保留接口注册以便测试选路逻辑。所有调用抛 501。
 */
export class StubAdapter implements CarrierAdapter {
  constructor(public readonly code: CarrierCode) {}

  private notReady(): never {
    throw new NotImplementedException(
      `承运商 ${this.code} 适配器将在 Phase 1 Week 2-3 接入，当前不可用`,
    );
  }

  async rate(_request: RateRequest): Promise<RateResult[]> {
    this.notReady();
  }

  async createShipment(_request: CreateShipmentRequest): Promise<CreateShipmentResult> {
    this.notReady();
  }

  async track(_request: TrackRequest): Promise<TrackingEventDto[]> {
    this.notReady();
  }

  async voidShipment(_request: VoidRequest): Promise<VoidResult> {
    this.notReady();
  }

  static guardAccount(code: CarrierCode): never {
    throw new ServiceUnavailableException(
      `承运商 ${code} 暂未实现，请使用 EasyPost 或等待 Week 2 交付`,
    );
  }
}
