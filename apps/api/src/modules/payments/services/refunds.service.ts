import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { EventEmitter2 } from '@nestjs/event-emitter';
import { PrismaService } from '../../../database/prisma.service';
import { RazorpayService } from '../../../integrations/razorpay/razorpay.service';
import { StripeService } from '../../../integrations/stripe/stripe.service';

interface Actor {
  id: string;
  roles: string[];
}

@Injectable()
export class RefundsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly config: ConfigService,
    private readonly razorpay: RazorpayService,
    private readonly stripe: StripeService,
    private readonly events: EventEmitter2,
  ) {}

  /**
   * Admin refund. Above the two-person threshold (default ₹50,000) the approver
   * must differ from the requester (spec 13.6). Emits payment.refunded so
   * enrollment + certificate revocation listeners fire.
   */
  async refundOrder(
    orderId: string,
    actor: Actor,
    opts: { amount?: number; reason?: string; approvedBy?: string },
  ) {
    const order = await this.prisma.order.findUnique({
      where: { id: orderId },
      include: { payments: { where: { status: 'CAPTURED' }, take: 1 } },
    });
    if (!order) throw new NotFoundException('Order not found');
    if (order.status !== 'PAID' && order.status !== 'PARTIALLY_REFUNDED') {
      throw new BadRequestException('Order is not refundable');
    }
    const payment = order.payments[0];
    if (!payment?.gatewayPaymentId) throw new BadRequestException('No captured payment');

    const amount = opts.amount ?? Number(order.total);
    const threshold = this.config.getOrThrow<number>('REFUND_TWO_PERSON_THRESHOLD');
    if (amount >= threshold) {
      if (!opts.approvedBy || opts.approvedBy === actor.id) {
        throw new ForbiddenException(
          'Refunds at or above the threshold require a second approver',
        );
      }
    }

    // Call the gateway.
    let gatewayRefundId: string;
    if (payment.gateway === 'RAZORPAY') {
      const r = await this.razorpay.refund(payment.gatewayPaymentId, amount, { orderId });
      gatewayRefundId = r.id;
    } else if (payment.gateway === 'STRIPE') {
      const r = await this.stripe.refund(payment.gatewayPaymentId, amount);
      gatewayRefundId = r.id;
    } else {
      gatewayRefundId = `manual_${Date.now()}`;
    }

    const full = amount >= Number(order.total);
    await this.prisma.$transaction(async (tx) => {
      await tx.refund.create({
        data: {
          paymentId: payment.id,
          amount: BigInt(amount),
          reason: opts.reason,
          gatewayRefundId,
          status: 'PROCESSED',
          requestedBy: actor.id,
          approvedBy: opts.approvedBy,
          processedAt: new Date(),
        },
      });
      await tx.order.update({
        where: { id: orderId },
        data: { status: full ? 'REFUNDED' : 'PARTIALLY_REFUNDED' },
      });
      if (full) {
        await tx.payment.update({ where: { id: payment.id }, data: { status: 'REFUNDED' } });
        // Revoke access for a full refund.
        await tx.enrollment.updateMany({
          where: { orderId },
          data: { status: 'REFUNDED' },
        });
      }
    });

    // Certificate revocation listens here (Phase 10).
    this.events.emit('payment.refunded', { orderId, amount, full });
    return { orderId, refunded: amount, status: full ? 'REFUNDED' : 'PARTIALLY_REFUNDED' };
  }
}
