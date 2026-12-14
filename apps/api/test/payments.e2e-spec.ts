import { TransformInterceptor } from '../src/common/interceptors/transform.interceptor';
/**
 * Payments e2e — validation + authz + webhook signature rejection. The full
 * order→gateway→webhook→provision saga is an integration test (needs gateway
 * sandbox credentials), not covered here.
 */
import { Test } from '@nestjs/testing';
import { INestApplication, ValidationPipe } from '@nestjs/common';
import request from 'supertest';
import { AppModule } from '../src/app.module';

describe('Payments (e2e)', () => {
  let app: INestApplication;
  let token = '';
  let courseId = '';

  beforeAll(async () => {
    const mod = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = mod.createNestApplication({rawBody:true});
    app.useGlobalInterceptors(new TransformInterceptor());
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, transform: true }));
    await app.init();
    const email = `pay_${Date.now()}@example.com`;
    const reg = await request(app.getHttpServer())
      .post('/v1/auth/register')
      .send({ email, password: 'Sup3rStr0ngPass!', fullName: 'Payer' });
    token = reg.body.data.accessToken;
    const c = await request(app.getHttpServer()).get('/v1/courses/qgis-mastery');
    courseId = c.body.data.id;
  });
  afterAll(async () => app?.close());

  const auth = () => ({ Authorization: `Bearer ${token}` });

  it('validates a seeded coupon (server-computed discount)', async () => {
    const res = await request(app.getHttpServer())
      .post('/v1/coupons/validate')
      .set(auth())
      .send({ code: 'MONSOON30', courseIds: [courseId] })
      .expect(201);
    expect(res.body.data.discount).toBeGreaterThan(0);
    expect(res.body.data.total).toBeLessThan(res.body.data.subtotal + res.body.data.tax);
  });

  it('rejects an unknown coupon', async () => {
    await request(app.getHttpServer())
      .post('/v1/coupons/validate')
      .set(auth())
      .send({ code: 'NOPE', courseIds: [courseId] })
      .expect(400);
  });

  it('requires an Idempotency-Key to create an order', async () => {
    await request(app.getHttpServer())
      .post('/v1/orders')
      .set(auth())
      .send({ items: [{ courseId }] })
      .expect(400);
  });

  it('rejects a Razorpay webhook with a bad signature', async () => {
    const res = await request(app.getHttpServer())
      .post('/v1/payments/razorpay/webhook')
      .set('x-razorpay-signature', 'deadbeef')
      .set('x-razorpay-event-id', `evt_${Date.now()}`)
      .send({ event: 'payment.captured', payload: { payment: { entity: { id: 'pay_x', order_id: 'order_x', amount: 100 } } } })
      .expect(200);
    expect(res.body.data.signatureOk).toBe(false);
  });
});
