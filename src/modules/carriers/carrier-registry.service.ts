import { BadRequestException, Injectable } from '@nestjs/common';
import { CarrierCode } from '../accounts/entities/carrier-account.entity';
import { CarrierAdapter } from './carrier.interface';
import { EasyPostAdapter } from './easypost/easypost.adapter';
import { FedexAdapter } from './fedex/fedex.adapter';
import { UpsAdapter } from './ups/ups.adapter';
import { StubAdapter } from './stub.adapter';

@Injectable()
export class CarrierRegistry {
  private readonly adapters: Record<CarrierCode, CarrierAdapter>;

  constructor(
    private readonly easypost: EasyPostAdapter,
    private readonly fedex: FedexAdapter,
    private readonly ups: UpsAdapter,
  ) {
    this.adapters = {
      easypost: this.easypost,
      fedex: this.fedex,
      ups: this.ups,
      usps: new StubAdapter('usps'),
    };
  }

  get(carrier: CarrierCode): CarrierAdapter {
    const adapter = this.adapters[carrier];
    if (!adapter) {
      throw new BadRequestException(`未知承运商 ${carrier}`);
    }
    return adapter;
  }

  listImplemented(): CarrierCode[] {
    return (Object.entries(this.adapters) as [CarrierCode, CarrierAdapter][])
      .filter(([, a]) => !(a instanceof StubAdapter))
      .map(([code]) => code);
  }
}
