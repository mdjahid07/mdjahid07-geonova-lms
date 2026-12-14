import { TransformInterceptor } from '../src/common/interceptors/transform.interceptor';
/**
 * Dashboard e2e — student aggregation + study-session lifecycle.
 * Requires migrated + seeded DB (uses the free intro-to-gis course).
 */
import { Test } from '@nestjs/testing';
import { INestApplication, ValidationPipe } from '@nestjs/common';
import request from 'supertest';
import { AppModule } from '../src/app.module';

describe('Dashboard (e2e)', () => {
  let app: INestApplication;
  let token = '';
  let courseId = '';

  beforeAll(async () => {
    const mod = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = mod.createNestApplication({rawBody:true});
    app.useGlobalInterceptors(new TransformInterceptor());
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, transform: true }));
    await app.init();
    const email = `dash_${Date.now()}@example.com`;
    const reg = await request(app.getHttpServer())
      .post('/v1/auth/register')
      .send({ email, password: 'Sup3rStr0ngPass!', fullName: 'Dasher' });
    token = reg.body.data.accessToken;
    const c = await request(app.getHttpServer()).get('/v1/courses/intro-to-gis');
    courseId = c.body.data.id;
  });
  afterAll(async () => app?.close());

  const auth = () => ({ Authorization: `Bearer ${token}` });

  it('returns an empty-ish dashboard for a new user', async () => {
    const res = await request(app.getHttpServer())
      .get('/v1/dashboard')
      .set(auth())
      .expect(200);
    expect(res.body.data.stats.coursesEnrolled).toBe(0);
    expect(res.body.data.continueLearning).toBeNull();
  });

  it('records a study session', async () => {
    const start = await request(app.getHttpServer())
      .post('/v1/study-sessions/start')
      .set(auth())
      .send({ courseId })
      .expect(201);
    const sessionId = start.body.data.sessionId;
    const end = await request(app.getHttpServer())
      .post(`/v1/study-sessions/${sessionId}/end`)
      .set(auth())
      .expect(201);
    expect(end.body.data.durationSec).toBeGreaterThanOrEqual(0);
  });

  it('shows continue-learning after enrolling', async () => {
    await request(app.getHttpServer())
      .post(`/v1/courses/${courseId}/enroll`)
      .set(auth())
      .expect(201);
    const res = await request(app.getHttpServer())
      .get('/v1/dashboard')
      .set(auth())
      .expect(200);
    expect(res.body.data.stats.coursesEnrolled).toBe(1);
    expect(res.body.data.continueLearning).not.toBeNull();
    expect(res.body.data.continueLearning.nextLesson).not.toBeNull();
  });
});
