import { Inject, Global, Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Queue } from 'bullmq';

/**
 * BullMQ queue producers. Consumers run in separate services:
 *  - GIS_EXTRACT / GIS_GRADE  → Python geo-worker (apps/geo-worker)
 *  - CERTIFICATE / MEDIA / NOTIFICATION → Node worker (apps/worker)
 * BullMQ's Redis layout is compatible across the Node and Python clients.
 */
export const QUEUE = {
  GIS_EXTRACT: 'gis-extract',
  GIS_GRADE: 'gis-grade',
  CERTIFICATE: 'certificate-issue',
  MEDIA: 'media',
  NOTIFICATION: 'notification',
} as const;

export const GIS_EXTRACT_QUEUE = Symbol('GIS_EXTRACT_QUEUE');
export const GIS_GRADE_QUEUE = Symbol('GIS_GRADE_QUEUE');

function redisConnection(config: ConfigService) {
  const url = new URL(config.getOrThrow<string>('REDIS_URL'));
  return {
    host: url.hostname,
    port: Number(url.port || 6379),
    password: url.password || undefined,
  };
}

@Global()
@Module({
  providers: [
    {
      provide: GIS_EXTRACT_QUEUE,
      inject: [ConfigService],
      useFactory: (config: ConfigService) =>
        new Queue(QUEUE.GIS_EXTRACT, { connection: redisConnection(config) }),
    },
    {
      provide: GIS_GRADE_QUEUE,
      inject: [ConfigService],
      useFactory: (config: ConfigService) =>
        new Queue(QUEUE.GIS_GRADE, { connection: redisConnection(config) }),
    },
  ],
  exports: [GIS_EXTRACT_QUEUE, GIS_GRADE_QUEUE],
})
export class QueuesModule {constructor(@Inject(GIS_EXTRACT_QUEUE) private extract:Queue,@Inject(GIS_GRADE_QUEUE) private grade:Queue){} async onModuleDestroy(){await Promise.all([this.extract.close(),this.grade.close()])} }
