import { Module } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { TypeOrmModule } from '@nestjs/typeorm';
import configuration from './config/configuration';
import { CryptoModule } from './common/crypto/crypto.module';
import { AccountsModule } from './modules/accounts/accounts.module';
import { AgentsModule } from './modules/agents/agents.module';
import { ApiKeysModule } from './modules/api-keys/api-keys.module';
import { CarriersModule } from './modules/carriers/carriers.module';
import { HealthModule } from './modules/health/health.module';
import { RateCacheModule } from './modules/rate-cache/rate-cache.module';
import { ShipmentsModule } from './modules/shipments/shipments.module';
import { WebhooksModule } from './modules/webhooks/webhooks.module';

@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
      load: [configuration],
      envFilePath: ['.env'],
    }),
    TypeOrmModule.forRootAsync({
      inject: [ConfigService],
      useFactory: (config: ConfigService) => ({
        type: 'postgres' as const,
        host: config.get<string>('database.host'),
        port: config.get<number>('database.port'),
        username: config.get<string>('database.username'),
        password: config.get<string>('database.password'),
        database: config.get<string>('database.database'),
        autoLoadEntities: true,
        synchronize: config.get<boolean>('database.synchronize') ?? false,
        logging: config.get<boolean>('database.logging') ?? false,
      }),
    }),
    CryptoModule,
    HealthModule,
    AccountsModule,
    AgentsModule,
    ApiKeysModule,
    CarriersModule,
    RateCacheModule,
    ShipmentsModule,
    WebhooksModule,
  ],
})
export class AppModule {}
