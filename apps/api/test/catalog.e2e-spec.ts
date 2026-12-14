import { TransformInterceptor } from '../src/common/interceptors/transform.interceptor';
/**
 * Catalog e2e. Requires migrated + seeded DB (CI provides it). Covers the
 * public catalog surface and the authoring authorization boundary.
 */
import { Test } from '@nestjs/testing';
import { INestApplication, ValidationPipe } from '@nestjs/common';
import request from 'supertest';
import { AppModule } from '../src/app.module';

describe('Catalog (e2e)', () => {
  let app: INestApplication;

  beforeAll(async () => {
    const mod = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = mod.createNestApplication({rawBody:true});
    app.useGlobalInterceptors(new TransformInterceptor());
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, transform: true }));
    await app.init();
  });
  afterAll(async () => app?.close());

  it('lists categories (public)', async () => {
    const res = await request(app.getHttpServer()).get('/v1/categories').expect(200);
    expect(Array.isArray(res.body.data)).toBe(true);
  });

  it('lists published courses (public)', async () => {
    const res = await request(app.getHttpServer())
      .get('/v1/courses?sort=popular')
      .expect(200);
    expect(res.body.data.items).toBeDefined();
    // priceAmount must be a serialized number (paise), not a BigInt string.
    if (res.body.data.items.length) {
      expect(typeof res.body.data.items[0].priceAmount).toBe('number');
    }
  });

  it('returns the seeded course detail with curriculum', async () => {
    const res = await request(app.getHttpServer())
      .get('/v1/courses/qgis-mastery')
      .expect(200);
    expect(res.body.data.slug).toBe('qgis-mastery');
    expect(res.body.data.modules.length).toBeGreaterThan(0);
  });

  it('blocks course creation without a token', async () => {
    await request(app.getHttpServer())
      .post('/v1/courses')
      .send({ title: 'Hack Course' })
      .expect(401);
  });

  it('registers a STUDENT and forbids them from creating a course', async () => {
    const email = `stu_${Date.now()}@example.com`;
    const reg = await request(app.getHttpServer())
      .post('/v1/auth/register')
      .send({ email, password: 'Sup3rStr0ngPass!', fullName: 'Stu' })
      .expect(201);
    await request(app.getHttpServer())
      .post('/v1/courses')
      .set('Authorization', `Bearer ${reg.body.data.accessToken}`)
      .send({ title: 'Student Attempt' })
      .expect(403);
  });
});
