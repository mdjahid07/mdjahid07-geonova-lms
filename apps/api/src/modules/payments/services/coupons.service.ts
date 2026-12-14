import { Injectable } from '@nestjs/common';
import { PricingService } from './pricing.service';

@Injectable()
export class CouponsService {
  constructor(private readonly pricing: PricingService) {}

  /** Server-computed discount preview for the checkout UI. */
  async validate(code: string, courseIds: string[], userId: string) {
    const quote = await this.pricing.quote(courseIds, code, userId, undefined);
    return {
      valid: quote.discount > 0,
      subtotal: quote.subtotal,
      discount: quote.discount,
      tax: quote.tax,
      total: quote.total,
      currency: 'INR',
    };
  }
}
