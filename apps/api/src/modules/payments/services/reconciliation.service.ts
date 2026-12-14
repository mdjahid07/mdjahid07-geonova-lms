import { Injectable, Logger } from '@nestjs/common';
import { PrismaService } from '../../../database/prisma.service';
import { RazorpayService } from '../../../integrations/razorpay/razorpay.service';
import { PaymentsService } from './payments.service';

/**
 * Sweeps PENDING orders older than N minutes and re-queries the gateway — the
 * safety net for a webhook that was late or lost (spec 2.4 / 3.2). Wire this to
 * a 5-minute cron in apps/worker; exposed as an admin endpoint too.
 */
@Injectable()
export class ReconciliationService {
  private readonly logger = new Logger(ReconciliationService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly razorpay: RazorpayService,
    private readonly payments: PaymentsService,
  ) {}

  async sweep(olderThanMinutes = 10, maxAgeHours = 1) {
    const now = Date.now();
    const orders = await this.prisma.order.findMany({
      where: {
        status: 'PENDING',
        gateway: 'RAZORPAY',
        gatewayOrderId: { not: null },
        createdAt: {
          lt: new Date(now - olderThanMinutes * 60_000),
          gt: new Date(now - maxAgeHours * 3600_000),
        },
      },
      take: 100,
    });

    let reconciled = 0;
    for (const order of orders) {
      const gw = await this.razorpay.fetchOrder(order.gatewayOrderId!);
      if (gw && gw.status === 'paid') {
        // Synthesize a capture so the same provisioning path runs.
        await this.payments.handleRazorpayReconciledPaid(order.id, gw);
        reconciled++;
      }
    }
    this.logger.log(`Reconciliation swept ${orders.length}, provisioned ${reconciled}`);
    return { swept: orders.length, reconciled };
  }
}
