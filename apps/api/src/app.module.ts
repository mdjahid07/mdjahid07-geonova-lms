import { Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { EventEmitterModule } from '@nestjs/event-emitter';
import { ThrottlerGuard, ThrottlerModule } from '@nestjs/throttler';
import { AppConfigModule } from './config/config.module';
import { DatabaseModule } from './database/database.module';
import { RedisModule } from './redis/redis.module';
import { QueuesModule } from './queues/queues.module';
import { S3Module } from './integrations/s3/s3.module';
import { GeoServerModule } from './integrations/geoserver/geoserver.module';
import { PaymentsIntegrationsModule } from './integrations/payments-integrations.module';
import { CommonModule } from './common/common.module';
import { JwtAuthGuard } from './common/guards/jwt-auth.guard';
import { AuthModule } from './modules/auth/auth.module';
import { UsersModule } from './modules/users/users.module';
import { CatalogModule } from './modules/catalog/catalog.module';
import { MediaModule } from './modules/media/media.module';
import { LearningModule } from './modules/learning/learning.module';
import { DatasetsModule } from './modules/datasets/datasets.module';
import { PaymentsModule } from './modules/payments/payments.module';
import { DashboardModule } from './modules/dashboard/dashboard.module';
import { AssessmentModule } from './modules/assessment/assessment.module';
import { ExamsModule } from './modules/exams/exams.module';
import { CertificatesModule } from './modules/certificates/certificates.module';
import { HealthController } from './health.controller';

@Module({
  imports: [
    AppConfigModule,
    DatabaseModule,
    RedisModule,
    QueuesModule,
    S3Module,
    GeoServerModule,
    PaymentsIntegrationsModule,
    CommonModule,
    EventEmitterModule.forRoot({ wildcard: true }),
    // Tiered rate limiting; per-route overrides via @Throttle().
    ThrottlerModule.forRoot([
      { name: 'default', ttl: 60_000, limit: 300 },
    ]),
    AuthModule,
    UsersModule,
    CatalogModule,
    MediaModule,
    LearningModule,
    DatasetsModule,
    PaymentsModule,
    DashboardModule,
    AssessmentModule,
    ExamsModule,
    CertificatesModule,
  ],
  controllers: [HealthController],
  providers: [
    // Order matters: authenticate first, then throttle.
    { provide: APP_GUARD, useClass: JwtAuthGuard },
    { provide: APP_GUARD, useClass: ThrottlerGuard },
  ],
})
export class AppModule {}
