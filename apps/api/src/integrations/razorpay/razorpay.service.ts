import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createHmac, timingSafeEqual } from 'crypto';

/**
 * Razorpay client via REST (no SDK needed). Card data never touches us —
 * checkout is gateway-hosted (PCI-DSS SAQ-A). We only create orders, verify
 * webhook HMAC against the RAW body, and issue refunds.
 */
@Injectable()
export class RazorpayService {
  private readonly logger = new Logger(RazorpayService.name);
  private readonly base = 'https://api.razorpay.com/v1';
  private readonly auth: string;

  constructor(private readonly config: ConfigService) {
    const id = this.config.getOrThrow<string>('RAZORPAY_KEY_ID');
    const secret = this.config.getOrThrow<string>('RAZORPAY_KEY_SECRET');
    this.auth = 'Basic ' + Buffer.from(`${id}:${secret}`).toString('base64');
  }

  get keyId(): string {
    return this.config.getOrThrow<string>('RAZORPAY_KEY_ID');
  }

  async createOrder(amountPaise: number, receipt: string, notes: Record<string, string>) {
    const res = await fetch(`${this.base}/orders`, {
      method: 'POST',
      headers: { Authorization: this.auth, 'Content-Type': 'application/json' },
      body: JSON.stringify({ amount: amountPaise, currency: 'INR', receipt, notes }),
    });
    if (!res.ok) {
      throw new Error(`Razorpay create order failed: ${res.status} ${await res.text()}`);
    }
    return (await res.json()) as { id: string; amount: number; status: string };
  }

  /** Verifies the webhook signature against the raw request body. */
  verifyWebhook(rawBody: Buffer, signature: string): boolean {
    const secret = this.config.getOrThrow<string>('RAZORPAY_WEBHOOK_SECRET');
    const expected = createHmac('sha256', secret).update(rawBody).digest('hex');
    try {
      return timingSafeEqual(Buffer.from(expected), Buffer.from(signature));
    } catch {
      return false;
    }
  }

  async fetchOrder(gatewayOrderId: string) {
    const res = await fetch(`${this.base}/orders/${gatewayOrderId}`, {
      headers: { Authorization: this.auth },
    });
    if (!res.ok) return null;
    return res.json() as Promise<{ id: string; status: string; amount_paid: number }>;
  }

  async refund(gatewayPaymentId: string, amountPaise: number, notes: Record<string, string>) {
    const res = await fetch(`${this.base}/payments/${gatewayPaymentId}/refund`, {
      method: 'POST',
      headers: { Authorization: this.auth, 'Content-Type': 'application/json' },
      body: JSON.stringify({ amount: amountPaise, notes }),
    });
    if (!res.ok) {
      throw new Error(`Razorpay refund failed: ${res.status} ${await res.text()}`);
    }
    return (await res.json()) as { id: string; status: string };
  }
}
