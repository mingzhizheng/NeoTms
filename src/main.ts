import { ValidationPipe } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module';
import { AllExceptionsFilter } from './common/filters/all-exceptions.filter';
import { EnvelopeInterceptor } from './common/interceptors/envelope.interceptor';

async function bootstrap() {
  const app = await NestFactory.create(AppModule, {
    bufferLogs: false,
  });

  const config = app.get(ConfigService);
  const port = config.get<number>('port') ?? 3939;

  app.setGlobalPrefix('api', { exclude: ['health'] });
  app.enableCors({
    origin: [
      config.get<string>('ycwus.baseUrl') ?? 'http://127.0.0.1:3838',
      'http://localhost:3838',
    ],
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

  await app.listen(port);
  console.log(`[neotms] listening on :${port}`);
}

bootstrap().catch((err) => {
  console.error('[neotms] bootstrap failed', err);
  process.exit(1);
});
