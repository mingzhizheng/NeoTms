import { Module } from '@nestjs/common';
import { AccountsModule } from '../accounts/accounts.module';
import { CarrierRegistry } from './carrier-registry.service';
import { EasyPostAdapter } from './easypost/easypost.adapter';

@Module({
  imports: [AccountsModule],
  providers: [EasyPostAdapter, CarrierRegistry],
  exports: [CarrierRegistry],
})
export class CarriersModule {}
