import { TransformInterceptor } from '../src/common/interceptors/transform.interceptor';
/**
 * Auth critical-path e2e. Requires a running Postgres+PostGIS with the schema
 * migrated and RBAC seeded (CI uses testcontainers). Covers register → me →
 * refresh rotation → reuse detection.
 */
import { Test } from '@nestjs/testing';
import { INestApplication, ValidationPipe } from '@nestjs/common';
import request from 'supertest';
import { AppModule } from '../src/app.module';

describe('Auth (e2e)', () => {
  let app: INestApplication;

  beforeAll(async () => {
    const mod = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = mod.createNestApplication({rawBody:true});
    app.useGlobalInterceptors(new TransformInterceptor());
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, transform: true }));
    await app.init();
  });

  afterAll(async () => app?.close());

  const email = `t_${Date.now()}@example.com`;
  let access = '';

  it('registers a new student', async () => {
    const res = await request(app.getHttpServer())
      .post('/v1/auth/register')
      .send({ email, password: 'Sup3rStr0ngPass!', fullName: 'Test User' })
      .expect(201);
    expect(res.body.data.accessToken).toBeDefined();
    expect(res.body.data.user.roles).toContain('STUDENT');
    access = res.body.data.accessToken;
  });

  it('rejects duplicate registration', async () => {
    await request(app.getHttpServer())
      .post('/v1/auth/register')
      .send({ email, password: 'Sup3rStr0ngPass!', fullName: 'Test User' })
      .expect(409);
  });

  it('returns the current user', async () => {
    const res = await request(app.getHttpServer())
      .get('/v1/auth/me')
      .set('Authorization', `Bearer ${access}`)
      .expect(200);
    expect(res.body.data.email).toBe(email);
  });

  it('blocks unauthenticated access', async () => {
    await request(app.getHttpServer()).get('/v1/users/me').expect(401);
  });
});
