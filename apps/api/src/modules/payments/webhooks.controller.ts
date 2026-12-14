import {
  Controller,
  Headers,
  HttpCode,
  Post,
  Req,
} from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { Request } from 'express';
import { Public } from '../../common/decorators/public.decorator';
import { PaymentsService } from './services/payments.service';

/**
 * Gateway webhooks — the provisioning source of truth. Public (no JWT) but the
 * signature is verified against the RAW body before anything is parsed. Requires
 * app.rawBody (set in main.ts) so req.rawBody is the untouched payload.
 */
@ApiTags('payments')
@Public()
@Controller('v1/payments')
export class WebhooksController {
  constructor(private readonly payments: PaymentsService) {}

  @HttpCode(200)
  @Post('razorpay/webhook')
  razorpay(
    @Req() req: Request & { rawBody?: Buffer },
    @Headers('x-razorpay-signature') signature: string,
    @Headers('x-razorpay-event-id') eventId: string,
  ) {
    const raw = req.rawBody ?? Buffer.from(JSON.stringify(req.body ?? {}));
    return this.payments.handleRazorpayWebhook(raw, signature ?? '', eventId ?? '');
  }

  @HttpCode(200)
  @Post('stripe/webhook')
  stripe(
    @Req() req: Request & { rawBody?: Buffer },
    @Headers('stripe-signature') signature: string,
  ) {
    const raw = req.rawBody ?? Buffer.from(JSON.stringify(req.body ?? {}));
    return this.payments.handleStripeWebhook(raw, signature ?? '');
  }
}
