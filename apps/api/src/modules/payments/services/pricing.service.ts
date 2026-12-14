import { BadRequestException, Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PrismaService } from '../../../database/prisma.service';

export interface PriceLine {
  courseId: string;
  title: string;
  unitPrice: number; // paise
}

export interface Quote {
  lines: PriceLine[];
  subtotal: number;
  discount: number;
  taxable: number;
  tax: number;
  cgst: number;
  sgst: number;
  igst: number;
  total: number;
  couponId?: string;
  intraState: boolean;
}

/**
 * Server-authoritative pricing. The client sends course ids + a coupon code and
 * NOTHING ELSE — every rupee is computed here (security spec 13.6). GST is split
 * CGST+SGST for intra-state supply, IGST for inter-state.
 */
@Injectable()
export class PricingService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly config: ConfigService,
  ) {}

  async quote(
    courseIds: string[],
    couponCode: string | undefined,
    userId: string,
    billingState: string | undefined,
  ): Promise<Quote> {
    if (courseIds.length === 0) throw new BadRequestException('No items');

    const courses = await this.prisma.course.findMany({
      where: { id: { in: courseIds }, status: 'PUBLISHED', deletedAt: null },
      select: { id: true, title: true, priceAmount: true },
    });
    if (courses.length !== courseIds.length) {
      throw new BadRequestException('One or more courses are unavailable');
    }

    // Reject courses the user is already enrolled in (no double purchase).
    const already = await this.prisma.enrollment.findMany({
      where: { userId, courseId: { in: courseIds } },
      select: { courseId: true },
    });
    if (already.length > 0) {
      throw new BadRequestException('Already enrolled in one or more of these courses');
    }

    const lines: PriceLine[] = courses.map((c) => ({
      courseId: c.id,
      title: c.title,
      unitPrice: Number(c.priceAmount),
    }));
    const subtotal = lines.reduce((s, l) => s + l.unitPrice, 0);

    const { discount, couponId } = await this.applyCoupon(
      couponCode,
      courseIds,
      subtotal,
      userId,
    );

    const taxable = Math.max(0, subtotal - discount);
    const gstRate = this.config.getOrThrow<number>('GST_RATE');
    const tax = Math.round((taxable * gstRate) / 100);

    const sellerState = this.config.getOrThrow<string>('SELLER_STATE');
    const intraState =
      !billingState || billingState.toUpperCase() === sellerState.toUpperCase();
    const cgst = intraState ? Math.round(tax / 2) : 0;
    const sgst = intraState ? tax - cgst : 0;
    const igst = intraState ? 0 : tax;

    return {
      lines,
      subtotal,
      discount,
      taxable,
      tax,
      cgst,
      sgst,
      igst,
      total: taxable + tax,
      couponId,
      intraState,
    };
  }

  private async applyCoupon(
    code: string | undefined,
    courseIds: string[],
    subtotal: number,
    userId: string,
  ): Promise<{ discount: number; couponId?: string }> {
    if (!code) return { discount: 0 };
    const coupon = await this.prisma.coupon.findUnique({ where: { code } });
    const now = new Date();
    if (
      !coupon ||
      coupon.isActive === false ||
      (coupon.validFrom && coupon.validFrom > now) ||
      (coupon.validUntil && coupon.validUntil < now)
    ) {
      throw new BadRequestException('Invalid or expired coupon');
    }
    if (coupon.minOrder && subtotal < Number(coupon.minOrder)) {
      throw new BadRequestException('Order below coupon minimum');
    }
    if (
      coupon.usageLimit != null &&
      (coupon.usageCount ?? 0) >= coupon.usageLimit
    ) {
      throw new BadRequestException('Coupon usage limit reached');
    }
    if (coupon.perUserLimit != null) {
      const used = await this.prisma.order.count({
        where: { userId, couponId: coupon.id, status: 'PAID' },
      });
      if (used >= coupon.perUserLimit) {
        throw new BadRequestException('Coupon already used');
      }
    }
    if (
      coupon.applicableCourseIds.length > 0 &&
      !courseIds.every((id) => coupon.applicableCourseIds.includes(id))
    ) {
      throw new BadRequestException('Coupon not applicable to these courses');
    }

    let discount = 0;
    if (coupon.type === 'PERCENT') {
      discount = Math.round((subtotal * Number(coupon.value)) / 100);
    } else {
      // FLAT / SCHOLARSHIP / REFERRAL / CORPORATE = flat paise
      discount = Number(coupon.value);
    }
    if (coupon.maxDiscount) {
      discount = Math.min(discount, Number(coupon.maxDiscount));
    }
    return { discount: Math.min(discount, subtotal), couponId: coupon.id };
  }
}
