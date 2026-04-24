import { Module } from '@nestjs/common';
import { AccountsModule } from '../accounts/accounts.module';
import { CarrierRegistry } from './carrier-registry.service';
import { EasyPostAdapter } from './easypost/easypost.adapter';
import { FedexAdapter } from './fedex/fedex.adapter';
import { UpsAdapter } from './ups/ups.adapter';
import { UspsAdapter } from './usps/usps.adapter';
import { OAuth2TokenCache } from './oauth2-token-cache.service';
import { CarrierErrorMapper } from './carrier-error.mapper';

@Module({
  imports: [AccountsModule],
  providers: [
    OAuth2TokenCache,
    CarrierErrorMapper,
    EasyPostAdapter,
    FedexAdapter,
    UpsAdapter,
    UspsAdapter,
    CarrierRegistry,
  ],
  exports: [CarrierRegistry, CarrierErrorMapper, OAuth2TokenCache],
})
export class CarriersModule {}
