import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { EventEmitter2 } from '@nestjs/event-emitter';
import { PrismaService } from '../../../database/prisma.service';
import { RazorpayService } from '../../../integrations/razorpay/razorpay.service';
import { StripeService } from '../../../integrations/stripe/stripe.service';

@Injectable()
export class PaymentsService {
  private readonly logger = new Logger(PaymentsService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly config: ConfigService,
    private readonly razorpay: RazorpayService,
    private readonly stripe: StripeService,
    private readonly events: EventEmitter2,
  ) {}

  // ---------- Razorpay webhook (provisioning source of truth) ----------
  async handleRazorpayWebhook(rawBody: Buffer, signature: string, eventId: string) {
    const ok = this.razorpay.verifyWebhook(rawBody, signature);
    const body = JSON.parse(rawBody.toString('utf8'));
    const evId = eventId || `${body.event}:${body.payload?.payment?.entity?.id ?? Date.now()}`;

    // Idempotency + replay protection: unique(gateway, event_id).
    const stored = await this.recordEvent('RAZORPAY', evId, body.event, body, ok);
    if (!stored.fresh) return { received: true, duplicate: true };
    if (!ok) {
      await this.markEventError('RAZORPAY', evId, 'signature verification failed');
      this.logger.warn('Razorpay webhook signature invalid');
      return { received: true, signatureOk: false };
    }

    if (body.event === 'payment.captured' || body.event === 'order.paid') {
      const entity = body.payload.payment.entity;
      await this.provision({
        gateway: 'RAZORPAY',
        gatewayOrderId: entity.order_id,
        gatewayPaymentId: entity.id,
        amount: entity.amount,
        method: entity.method,
        raw: entity,
      });
    } else if (body.event === 'payment.failed') {
      const entity = body.payload.payment.entity;
      await this.recordFailedPayment('RAZORPAY', entity.order_id, entity);
    }
    await this.markEventProcessed('RAZORPAY', evId);
    return { received: true };
  }

  // ---------- Stripe webhook ----------
  async handleStripeWebhook(rawBody: Buffer, signature: string) {
    let event;
    try {
      event = this.stripe.constructEvent(rawBody, signature);
    } catch (e: any) {
      this.logger.warn(`Stripe signature invalid: ${e.message}`);
      return { received: true, signatureOk: false };
    }
    const stored = await this.recordEvent('STRIPE', event.id, event.type, event as any, true);
    if (!stored.fresh) return { received: true, duplicate: true };

    if (event.type === 'payment_intent.succeeded') {
      const pi = event.data.object as any;
      await this.provision({
        gateway: 'STRIPE',
        gatewayOrderId: pi.metadata?.orderId,
        gatewayPaymentId: pi.id,
        amount: pi.amount,
        method: 'card',
        raw: pi,
        matchBy: 'orderId',
      });
    }
    await this.markEventProcessed('STRIPE', event.id);
    return { received: true };
  }

  /** Reconciliation cron path: a PENDING order the gateway reports as paid. */
  async handleRazorpayReconciledPaid(orderId: string, gwOrder: { id: string; amount_paid: number }) {
    await this.provision({
      gateway: 'RAZORPAY',
      gatewayOrderId: orderId,
      gatewayPaymentId: `reconciled_${gwOrder.id}`,
      amount: gwOrder.amount_paid ?? 0,
      method: 'reconciled',
      raw: gwOrder,
      matchBy: 'orderId',
    });
  }

  /**
   * The provisioning saga (spec 2.4): in ONE transaction create the payment,
   * flip the order to PAID, provision enrollments, and issue the invoice.
   * Idempotent — a replayed capture for an already-PAID order is a no-op.
   */
  private async provision(input: {
    gateway: 'RAZORPAY' | 'STRIPE';
    gatewayOrderId: string;
    gatewayPaymentId: string;
    amount: number;
    method: string;
    raw: unknown;
    matchBy?: 'gatewayOrderId' | 'orderId';
  }) {
    const order = await this.prisma.order.findFirst({
      where:
        input.matchBy === 'orderId'
          ? { id: input.gatewayOrderId }
          : { gatewayOrderId: input.gatewayOrderId },
      include: { items: true },
    });
    if (!order) {
      this.logger.error(`Webhook for unknown order ${input.gatewayOrderId}`);
      return;
    }
    if (order.status === 'PAID') return; // already provisioned

    await this.prisma.$transaction(async (tx) => {
      await tx.payment.upsert({
        where: {
          gateway_gatewayPaymentId: {
            gateway: input.gateway,
            gatewayPaymentId: input.gatewayPaymentId,
          },
        },
        create: {
          orderId: order.id,
          gateway: input.gateway,
          gatewayPaymentId: input.gatewayPaymentId,
          status: 'CAPTURED',
          amount: BigInt(input.amount),
          method: input.method,
          rawPayload: input.raw as any,
          capturedAt: new Date(),
        },
        update: { status: 'CAPTURED', capturedAt: new Date() },
      });

      await tx.order.update({ where: { id: order.id }, data: { status: 'PAID' } });

      // Provision one enrollment per course item (idempotent).
      for (const item of order.items) {
        if (!item.courseId) continue;
        await tx.enrollment.upsert({
          where: { userId_courseId: { userId: order.userId, courseId: item.courseId } },
          create: {
            userId: order.userId,
            courseId: item.courseId,
            orderId: order.id,
            status: 'ACTIVE',
          },
          update: { status: 'ACTIVE', orderId: order.id },
        });
        await tx.course.update({
          where: { id: item.courseId },
          data: { enrollmentCount: { increment: 1 } },
        });
      }

      // Bump coupon usage.
      if (order.couponId) {
        await tx.coupon.update({
          where: { id: order.couponId },
          data: { usageCount: { increment: 1 } },
        });
      }

      // GST invoice row (PDF rendering is a worker job — Phase 10/notifications).
      await this.issueInvoice(tx, order);
    });

    this.events.emit('order.paid', { orderId: order.id, userId: order.userId });
    for (const item of order.items) {
      if (item.courseId) {
        this.events.emit('enrollment.created', {
          userId: order.userId,
          courseId: item.courseId,
          orderId: order.id,
        });
      }
    }
    this.logger.log(`Provisioned order ${order.orderNo}`);
  }

  private async issueInvoice(tx: any, order: any) {
    const fy = this.config.getOrThrow<string>('INVOICE_FY');
    const rows = await tx.$queryRaw<{ n: bigint }[]>`SELECT nextval('lms.invoice_seq') AS n`;
    const invoiceNo = `GNA/${fy}/${String(rows[0].n).padStart(6, '0')}`;

    const taxable = Number(order.subtotal) - Number(order.discount);
    const tax = Number(order.tax);
    const sellerState = this.config.getOrThrow<string>('SELLER_STATE');
    const intra =
      !order.placeOfSupply ||
      order.placeOfSupply.toUpperCase() === sellerState.toUpperCase();
    const cgst = intra ? Math.round(tax / 2) : 0;
    const sgst = intra ? tax - cgst : 0;
    const igst = intra ? 0 : tax;

    await tx.invoice.create({
      data: {
        invoiceNo,
        orderId: order.id,
        userId: order.userId,
        gstin: order.billingAddress?.gstin ?? null,
        taxableValue: BigInt(taxable),
        cgst: BigInt(cgst),
        sgst: BigInt(sgst),
        igst: BigInt(igst),
        total: BigInt(Number(order.total)),
      },
    });
  }

  private async recordFailedPayment(gateway: any, gatewayOrderId: string, entity: any) {
    const order = await this.prisma.order.findFirst({ where: { gatewayOrderId } });
    if (!order) return;
    await this.prisma.payment.create({
      data: {
        orderId: order.id,
        gateway,
        gatewayPaymentId: entity.id,
        status: 'FAILED',
        amount: BigInt(entity.amount ?? 0),
        errorCode: entity.error_code,
        errorDescription: entity.error_description,
        rawPayload: entity,
      },
    });
  }

  // ---------- admin reconciliation view ----------
  async adminList(params: { status?: string; page: number; limit: number }) {
    const where = params.status ? { status: params.status as any } : {};
    const [items, total] = await Promise.all([
      this.prisma.order.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        skip: (params.page - 1) * params.limit,
        take: params.limit,
        include: { payments: true },
      }),
      this.prisma.order.count({ where }),
    ]);
    return {
      items: items.map((o) => ({
        orderId: o.id,
        orderNo: o.orderNo,
        status: o.status,
        total: Number(o.total),
        gateway: o.gateway,
        createdAt: o.createdAt,
        payments: o.payments.map((p) => ({
          status: p.status,
          amount: Number(p.amount),
          gatewayPaymentId: p.gatewayPaymentId,
        })),
      })),
      total,
    };
  }

  // ---------- webhook_events bookkeeping ----------
  private async recordEvent(
    gateway: string,
    eventId: string,
    eventType: string,
    payload: any,
    signatureOk: boolean,
  ): Promise<{ fresh: boolean }> {
    try {
      await this.prisma.webhookEvent.create({
        data: { gateway, eventId, eventType, payload, signatureOk },
      });
      return { fresh: true };
    } catch {
      // Unique(gateway,event_id) violation = replay.
      return { fresh: false };
    }
  }

  private async markEventProcessed(gateway: string, eventId: string) {
    await this.prisma.webhookEvent.updateMany({
      where: { gateway, eventId },
      data: { processedAt: new Date() },
    });
  }

  private async markEventError(gateway: string, eventId: string, error: string) {
    await this.prisma.webhookEvent.updateMany({
      where: { gateway, eventId },
      data: { error },
    });
  }
}
