import { NestFactory } from '@nestjs/core';
import { ValidationPipe, Logger } from '@nestjs/common';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import helmet from 'helmet';
import cookieParser from 'cookie-parser';
import { AppModule } from './app.module';
import { AllExceptionsFilter } from './common/filters/all-exceptions.filter';
import { TransformInterceptor } from './common/interceptors/transform.interceptor';

// BigInt (money is paise as BIGINT) is not JSON-serializable by default.
// Response mappers convert explicitly, but this guards anything that slips through.
(BigInt.prototype as any).toJSON = function () {
  return Number(this);
};

async function bootstrap() {
  // rawBody: true exposes req.rawBody for gateway webhook signature verification.
  const app = await NestFactory.create(AppModule, { bufferLogs: false, rawBody: true });
  const config = app.get<import('@nestjs/config').ConfigService>(
    (await import('@nestjs/config')).ConfigService,
  );

  app.use(helmet());
  app.use(cookieParser());
  app.enableCors({
    origin: config.getOrThrow<string>('CORS_ORIGINS').split(','),
    credentials: true,
  });

  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
      transformOptions: { enableImplicitConversion: false },
    }),
  );
  app.useGlobalFilters(new AllExceptionsFilter());
  app.useGlobalInterceptors(new TransformInterceptor());

  if (config.get('NODE_ENV') !== 'production') {
    const swagger = new DocumentBuilder()
      .setTitle('GeoNova LMS API')
      .setDescription('Geospatial LMS — REST API')
      .setVersion('1.0')
      .addBearerAuth()
      .build();
    const doc = SwaggerModule.createDocument(app, swagger);
    SwaggerModule.setup('docs', app, doc);
  }

  const port = config.getOrThrow<number>('API_PORT');
  await app.listen(port);
  new Logger('Bootstrap').log(`API listening on http://localhost:${port} (docs at /docs)`);
}
bootstrap();
