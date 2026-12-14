import { TransformInterceptor } from '../src/common/interceptors/transform.interceptor';
/**
 * Datasets e2e — authorization boundary + public listing. The full
 * upload→geo-worker→GeoServer flow is an integration test (needs MinIO +
 * GeoServer via docker-compose), not covered here.
 */
import { Test } from '@nestjs/testing';
import { INestApplication, ValidationPipe } from '@nestjs/common';
import request from 'supertest';
import { AppModule } from '../src/app.module';

describe('Datasets (e2e)', () => {
  let app: INestApplication;
  let studentToken = '';

  beforeAll(async () => {
    const mod = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = mod.createNestApplication({rawBody:true});
    app.useGlobalInterceptors(new TransformInterceptor());
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, transform: true }));
    await app.init();
    const email = `ds_${Date.now()}@example.com`;
    const reg = await request(app.getHttpServer())
      .post('/v1/auth/register')
      .send({ email, password: 'Sup3rStr0ngPass!', fullName: 'DS Student' });
    studentToken = reg.body.data.accessToken;
  });
  afterAll(async () => app?.close());

  it('lists datasets publicly', async () => {
    const res = await request(app.getHttpServer()).get('/v1/datasets').expect(200);
    expect(res.body.data.items).toBeDefined();
  });

  it('requires auth for upload-url', async () => {
    await request(app.getHttpServer())
      .post('/v1/datasets/upload-url')
      .send({ title: 'x', kind: 'VECTOR', format: 'GEOJSON', fileName: 'a.geojson', fileSizeBytes: 10 })
      .expect(401);
  });

  it('forbids a student from requesting an upload URL', async () => {
    await request(app.getHttpServer())
      .post('/v1/datasets/upload-url')
      .set('Authorization', `Bearer ${studentToken}`)
      .send({ title: 'x', kind: 'VECTOR', format: 'GEOJSON', fileName: 'a.geojson', fileSizeBytes: 10 })
      .expect(403);
  });

  it('rejects the internal ready endpoint without the internal key', async () => {
    await request(app.getHttpServer())
      .post('/v1/internal/datasets/00000000-0000-0000-0000-000000000000/ready')
      .send({})
      .expect(401);
  });
});
