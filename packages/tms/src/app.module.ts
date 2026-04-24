import { Module } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { TypeOrmModule } from '@nestjs/typeorm';
import { LoggerModule } from 'nestjs-pino';
import { randomUUID } from 'crypto';
import type { IncomingMessage } from 'http';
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
    LoggerModule.forRoot({
      pinoHttp: {
        // Single-line JSON in prod; pretty in dev when LOG_PRETTY=true.
        transport:
          process.env.LOG_PRETTY === 'true'
            ? { target: 'pino-pretty', options: { singleLine: true } }
            : undefined,
        level: process.env.LOG_LEVEL ?? 'info',
        // Stable correlation id surfaced as both X-Request-Id response header
        // and `req.id` field on every log line.
        genReqId: (req) => {
          const incoming = (req as IncomingMessage).headers['x-request-id'];
          if (typeof incoming === 'string' && incoming.length > 0) return incoming;
          return randomUUID();
        },
        customProps: () => ({ service: 'neotms' }),
        // Healthcheck spam suppression.
        autoLogging: {
          ignore: (req) => (req as IncomingMessage).url === '/health',
        },
        serializers: {
          // Drop the noisy headers blob; keep what matters for debugging.
          req: (req) => ({
            id: (req as { id?: string }).id,
            method: (req as { method?: string }).method,
            url: (req as { url?: string }).url,
          }),
          res: (res) => ({
            statusCode: (res as { statusCode?: number }).statusCode,
          }),
        },
      },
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
