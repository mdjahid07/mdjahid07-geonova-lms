import { TransformInterceptor } from '../src/common/interceptors/transform.interceptor';
/**
 * Exams e2e — authorization boundaries. Full attempt→grade flow is covered by
 * the grader unit test (src/modules/exams/services/grader.spec.ts) plus manual
 * integration; here we assert the authoring/taking guards.
 */
import { Test } from '@nestjs/testing';
import { INestApplication, ValidationPipe } from '@nestjs/common';
import request from 'supertest';
import { AppModule } from '../src/app.module';

describe('Exams (e2e)', () => {
  let app: INestApplication;
  let studentToken = '';
  let courseId = '';

  beforeAll(async () => {
    const mod = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = mod.createNestApplication({rawBody:true});
    app.useGlobalInterceptors(new TransformInterceptor());
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, transform: true }));
    await app.init();
    const email = `exam_${Date.now()}@example.com`;
    const reg = await request(app.getHttpServer())
      .post('/v1/auth/register')
      .send({ email, password: 'Sup3rStr0ngPass!', fullName: 'Exam Student' });
    studentToken = reg.body.data.accessToken;
    const c = await request(app.getHttpServer()).get('/v1/courses/qgis-mastery');
    courseId = c.body.data.id;
  });
  afterAll(async () => app?.close());

  const auth = () => ({ Authorization: `Bearer ${studentToken}` });

  it('forbids a student from creating a question bank', async () => {
    await request(app.getHttpServer())
      .post('/v1/question-banks')
      .set(auth())
      .send({ name: 'Bank' })
      .expect(403);
  });

  it('forbids a student from creating an exam', async () => {
    await request(app.getHttpServer())
      .post(`/v1/courses/${courseId}/exams`)
      .set(auth())
      .send({ title: 'Quiz', durationMinutes: 30, blueprint: [] })
      .expect(403);
  });

  it('lists exams for the course (published only for learners)', async () => {
    const res = await request(app.getHttpServer())
      .get(`/v1/courses/${courseId}/exams`)
      .set(auth())
      .expect(200);
    expect(Array.isArray(res.body.data)).toBe(true);
  });
});
