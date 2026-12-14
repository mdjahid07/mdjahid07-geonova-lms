import { Module } from '@nestjs/common';
import { OrdersController } from './orders.controller';
import { WebhooksController } from './webhooks.controller';
import { AdminPaymentsController } from './admin-payments.controller';
import { OrdersService } from './services/orders.service';
import { PricingService } from './services/pricing.service';
import { CouponsService } from './services/coupons.service';
import { PaymentsService } from './services/payments.service';
import { RefundsService } from './services/refunds.service';
import { ReconciliationService } from './services/reconciliation.service';

@Module({
  controllers: [OrdersController, WebhooksController, AdminPaymentsController],
  providers: [
    OrdersService,
    PricingService,
    CouponsService,
    PaymentsService,
    RefundsService,
    ReconciliationService,
  ],
  exports: [PaymentsService],
})
export class PaymentsModule {}
