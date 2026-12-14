import { Global, Module } from '@nestjs/common';
import { RazorpayService } from './razorpay/razorpay.service';
import { StripeService } from './stripe/stripe.service';

@Global()
@Module({
  providers: [RazorpayService, StripeService],
  exports: [RazorpayService, StripeService],
})
export class PaymentsIntegrationsModule {}
