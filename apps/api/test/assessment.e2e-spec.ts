import { TransformInterceptor } from '../src/common/interceptors/transform.interceptor';
/**
 * Assessment e2e — authorization boundaries for assignments/submissions and the
 * internal auto-grade callback guard. Full submit→auto-grade flow needs MinIO +
 * geo-worker (Phase 8) via docker-compose.
 */
import { Test } from '@nestjs/testing';
import { INestApplication, ValidationPipe } from '@nestjs/common';
import request from 'supertest';
import { AppModule } from '../src/app.module';

describe('Assessment (e2e)', () => {
  let app: INestApplication;
  let studentToken = '';
  let courseId = '';

  beforeAll(async () => {
    const mod = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = mod.createNestApplication({rawBody:true});
    app.useGlobalInterceptors(new TransformInterceptor());
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, transform: true }));
    await app.init();
    const email = `asmt_${Date.now()}@example.com`;
    const reg = await request(app.getHttpServer())
      .post('/v1/auth/register')
      .send({ email, password: 'Sup3rStr0ngPass!', fullName: 'Asmt Student' });
    studentToken = reg.body.data.accessToken;
    const c = await request(app.getHttpServer()).get('/v1/courses/intro-to-gis');
    courseId = c.body.data.id;
  });
  afterAll(async () => app?.close());

  const auth = () => ({ Authorization: `Bearer ${studentToken}` });

  it('forbids a student from creating an assignment', async () => {
    await request(app.getHttpServer())
      .post(`/v1/courses/${courseId}/assignments`)
      .set(auth())
      .send({ title: 'X', instructionsMd: 'do it' })
      .expect(403);
  });

  it('forbids the grading queue to a student', async () => {
    await request(app.getHttpServer())
      .get('/v1/instructor/grading-queue')
      .set(auth())
      .expect(403);
  });

  it('rejects the internal auto-graded callback without the internal key', async () => {
    await request(app.getHttpServer())
      .post('/v1/internal/submissions/00000000-0000-0000-0000-000000000000/auto-graded')
      .send({ autoScore: 45 })
      .expect(401);
  });
});
