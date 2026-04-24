import { ValidationPipe } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { NestFactory } from '@nestjs/core';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import { Logger } from 'nestjs-pino';
import { AppModule } from './app.module';
import { AllExceptionsFilter } from './common/filters/all-exceptions.filter';
import { EnvelopeInterceptor } from './common/interceptors/envelope.interceptor';

function parseCorsOrigins(raw: string | undefined): string[] | true {
  if (!raw || raw.trim() === '*') return true;
  return raw
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
}

async function bootstrap() {
  const app = await NestFactory.create(AppModule, {
    bufferLogs: true,
  });

  // Adopt nestjs-pino as the global Logger so every existing
  // `new Logger(ctx).warn(...)` call inside services is captured as
  // structured JSON with request correlation when called from a request
  // scope.
  app.useLogger(app.get(Logger));

  const config = app.get(ConfigService);
  const port = config.get<number>('port') ?? 3939;

  app.setGlobalPrefix('api', { exclude: ['health'] });

  app.enableCors({
    origin: parseCorsOrigins(process.env.CORS_ORIGINS),
    credentials: true,
  });

  app.useGlobalPipes(
    new ValidationPipe({
      transform: true,
      whitelist: true,
      forbidNonWhitelisted: true,
    }),
  );
  app.useGlobalInterceptors(new EnvelopeInterceptor());
  app.useGlobalFilters(new AllExceptionsFilter());

  // OpenAPI / Swagger — served at /api/docs (and JSON at /api/docs-json)
  if ((process.env.SWAGGER_ENABLED ?? 'true').toLowerCase() !== 'false') {
    const docCfg = new DocumentBuilder()
      .setTitle('NeoTMS API')
      .setDescription(
        'Unified shipping API surface for any WMS: rate shopping, label purchase, ' +
          'tracking, and void across FedEx / UPS / USPS / EasyPost. ' +
          'Authenticate with either a JWT (header `Authorization: Bearer <jwt>`) or ' +
          'an API Key (header `X-Api-Key: <key>`). See /docs for per-endpoint schemas.',
      )
      .setVersion(process.env.npm_package_version ?? '0.0.1')
      .addBearerAuth(
        { type: 'http', scheme: 'bearer', bearerFormat: 'JWT' },
        'jwt',
      )
      .addApiKey({ type: 'apiKey', in: 'header', name: 'X-Api-Key' }, 'apiKey')
      .build();
    const document = SwaggerModule.createDocument(app, docCfg);
    SwaggerModule.setup('api/docs', app, document, {
      swaggerOptions: { persistAuthorization: true },
    });
  }

  await app.listen(port);
  app
    .get(Logger)
    .log(
      `[neotms] listening on :${port} (docs: /api/docs)`,
      'Bootstrap',
    );
}

bootstrap().catch((err) => {
  // eslint-disable-next-line no-console
  console.error('[neotms] bootstrap failed', err);
  process.exit(1);
});
