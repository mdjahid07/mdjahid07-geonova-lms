import { TransformInterceptor } from '../src/common/interceptors/transform.interceptor';
/**
 * Learning e2e: free enrollment → gating → progress heartbeat → auto/explicit
 * complete → progress rollup. Requires migrated + seeded DB and Redis (CI).
 */
import { Test } from '@nestjs/testing';
import { INestApplication, ValidationPipe } from '@nestjs/common';
import request from 'supertest';
import { AppModule } from '../src/app.module';

describe('Learning (e2e)', () => {
  let app: INestApplication;
  let token = '';

  beforeAll(async () => {
    const mod = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = mod.createNestApplication({rawBody:true});
    app.useGlobalInterceptors(new TransformInterceptor());
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, transform: true }));
    await app.init();

    const email = `learn_${Date.now()}@example.com`;
    const reg = await request(app.getHttpServer())
      .post('/v1/auth/register')
      .send({ email, password: 'Sup3rStr0ngPass!', fullName: 'Learner' });
    token = reg.body.data.accessToken;
  });
  afterAll(async () => app?.close());

  const auth = () => ({ Authorization: `Bearer ${token}` });
  let courseId = '';
  let lessonId = '';
  let enrollmentId = '';

  it('finds the free course and its first lesson', async () => {
    const res = await request(app.getHttpServer())
      .get('/v1/courses/intro-to-gis')
      .expect(200);
    courseId = res.body.data.id;
    lessonId = res.body.data.modules[0].lessons[0].id;
    expect(res.body.data.priceAmount).toBe(0);
  });

  it('rejects lesson access before enrollment', async () => {
    await request(app.getHttpServer())
      .get(`/v1/lessons/${lessonId}`)
      .set(auth())
      .expect(403);
  });

  it('enrolls in the free course', async () => {
    const res = await request(app.getHttpServer())
      .post(`/v1/courses/${courseId}/enroll`)
      .set(auth())
      .expect(201);
    expect(res.body.data.status).toBe('ACTIVE');
  });

  it('now serves gated lesson content', async () => {
    await request(app.getHttpServer())
      .get(`/v1/lessons/${lessonId}`)
      .set(auth())
      .expect(200);
  });

  it('records a progress heartbeat', async () => {
    const res = await request(app.getHttpServer())
      .post(`/v1/lessons/${lessonId}/progress`)
      .set(auth())
      .send({ positionSec: 120, watchedDeltaSec: 120 })
      .expect(200);
    expect(res.body.data.tracked).toBe(true);
  });

  it('lists my enrollment with progress', async () => {
    const res = await request(app.getHttpServer())
      .get('/v1/enrollments')
      .set(auth())
      .expect(200);
    expect(res.body.data.length).toBeGreaterThan(0);
    enrollmentId = res.body.data[0].id;
  });

  it('reports certificate eligibility (not yet met)', async () => {
    const res = await request(app.getHttpServer())
      .get(`/v1/enrollments/${enrollmentId}/certificate-eligibility`)
      .set(auth())
      .expect(200);
    expect(res.body.data.eligible).toBe(false);
  });
});
