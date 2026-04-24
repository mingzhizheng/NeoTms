import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AuthModule } from '../../common/auth/auth.module';
import { AccountsModule } from '../accounts/accounts.module';
import { CarriersModule } from '../carriers/carriers.module';
import { TrackingEvent } from '../tracking/entities/tracking-event.entity';
import { WebhooksModule } from '../webhooks/webhooks.module';
import { AgentsModule } from '../agents/agents.module';
import { RateCacheModule } from '../rate-cache/rate-cache.module';
import { Shipment } from './entities/shipment.entity';
import { ShipmentQuote } from './entities/shipment-quote.entity';
import { ShipmentsAdminController } from './shipments-admin.controller';
import { ShipmentsController } from './shipments.controller';
import { ShipmentsService } from './shipments.service';

@Module({
  imports: [
    TypeOrmModule.forFeature([Shipment, ShipmentQuote, TrackingEvent]),
    AuthModule,
    AccountsModule,
    CarriersModule,
    WebhooksModule,
    AgentsModule,
    RateCacheModule,
  ],
  controllers: [ShipmentsController, ShipmentsAdminController],
  providers: [ShipmentsService],
  exports: [ShipmentsService],
})
export class ShipmentsModule {}
