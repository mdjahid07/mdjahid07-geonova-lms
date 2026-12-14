import { TransformInterceptor } from '../src/common/interceptors/transform.interceptor';
/**
 * Certificates e2e — public verify semantics + authz. Full issue flow is driven
 * by domain events (progress.threshold_reached / exam.attempt.graded) and is an
 * integration test; here we assert the verify + guard behavior.
 */
import { Test } from '@nestjs/testing';
import { INestApplication, ValidationPipe } from '@nestjs/common';
import request from 'supertest';
import { AppModule } from '../src/app.module';

describe('Certificates (e2e)', () => {
  let app: INestApplication;
  let token = '';

  beforeAll(async () => {
    const mod = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = mod.createNestApplication({rawBody:true});
    app.useGlobalInterceptors(new TransformInterceptor());
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, transform: true }));
    await app.init();
    const email = `cert_${Date.now()}@example.com`;
    const reg = await request(app.getHttpServer())
      .post('/v1/auth/register')
      .send({ email, password: 'Sup3rStr0ngPass!', fullName: 'Cert User' });
    token = reg.body.data.accessToken;
  });
  afterAll(async () => app?.close());

  it('public verify of an unknown cert → 404 (typo/fake, never ambiguous)', async () => {
    await request(app.getHttpServer())
      .get('/v1/public/certificates/GNA-2026-FAKE-999999')
      .expect(404);
  });

  it('lists my certificates (empty for a new user)', async () => {
    const res = await request(app.getHttpServer())
      .get('/v1/certificates')
      .set({ Authorization: `Bearer ${token}` })
      .expect(200);
    expect(res.body.data).toEqual([]);
  });

  it('forbids revocation without the certificate:revoke permission', async () => {
    await request(app.getHttpServer())
      .post('/v1/admin/certificates/00000000-0000-0000-0000-000000000000/revoke')
      .set({ Authorization: `Bearer ${token}` })
      .send({ reason: 'x' })
      .expect(403);
  });
});
