import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PrismaService } from '../../../database/prisma.service';
import { RazorpayService } from '../../../integrations/razorpay/razorpay.service';
import { PricingService } from './pricing.service';
import { CreateOrderDto } from '../dto/payments.dto';

interface Actor {
  id: string;
  email: string;
  roles: string[];
}

@Injectable()
export class OrdersService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly config: ConfigService,
    private readonly pricing: PricingService,
    private readonly razorpay: RazorpayService,
  ) {}

  private async nextOrderNo(): Promise<string> {
    const fy = this.config.getOrThrow<string>('INVOICE_FY');
    const rows = await this.prisma.$queryRaw<{ n: bigint }[]>`SELECT nextval('lms.order_seq') AS n`;
    return `GNA-ORD-${fy}-${String(rows[0].n).padStart(6, '0')}`;
  }

  private money(o: any) {
    return {
      subtotal: Number(o.subtotal),
      discount: Number(o.discount),
      tax: Number(o.tax),
      total: Number(o.total),
      currency: o.currency,
    };
  }

  /**
   * Creates a PENDING order with an idempotency key, prices computed
   * server-side, and a Razorpay gateway order. The webhook — never this call —
   * provisions enrollment (saga step 1). Re-submitting the same Idempotency-Key
   * returns the existing order rather than creating a duplicate/double charge.
   */
  async create(dto: CreateOrderDto, actor: Actor, idempotencyKey: string) {
    if (!idempotencyKey) {
      throw new BadRequestException('Idempotency-Key header is required');
    }
    const existing = await this.prisma.order.findUnique({
      where: { idempotencyKey },
      include: { items: true },
    });
    if(existing&&existing.userId!==actor.id)throw new ForbiddenException();
    if (existing) return this.checkoutResponse(existing);
    if(this.razorpay.keyId.includes('changeme'))throw new BadRequestException('Paid enrollment is not configured yet.');

    const courseIds = dto.items.map((i) => i.courseId);
    const quote = await this.pricing.quote(
      courseIds,
      dto.couponCode,
      actor.id,
      dto.billingState,
    );

    const orderNo = await this.nextOrderNo();
    const order = await this.prisma.order.create({
      data: {
        orderNo,
        userId: actor.id,
        status: 'PENDING',
        currency: 'INR',
        subtotal: BigInt(quote.subtotal),
        discount: BigInt(quote.discount),
        tax: BigInt(quote.tax),
        total: BigInt(quote.total),
        couponId: quote.couponId,
        idempotencyKey,
        gateway: 'RAZORPAY',
        placeOfSupply: dto.billingState,
        billingAddress: dto.gstin ? { gstin: dto.gstin, state: dto.billingState } : undefined,
        items: {
          create: quote.lines.map((l) => ({
            courseId: l.courseId,
            title: l.title,
            unitPrice: BigInt(l.unitPrice),
            quantity: 1,
            lineTotal: BigInt(l.unitPrice),
          })),
        },
      },
      include: { items: true },
    });

    // Gateway order (amount in paise). Free orders (total 0) skip the gateway.
    if (quote.total > 0) {
      const gwOrder = await this.razorpay.createOrder(quote.total, orderNo, {
        orderId: order.id,
        userId: actor.id,
      });
      await this.prisma.order.update({
        where: { id: order.id },
        data: { gatewayOrderId: gwOrder.id },
      });
      (order as any).gatewayOrderId = gwOrder.id;
    }

    return this.checkoutResponse(order, actor.email);
  }

  private checkoutResponse(order: any, email?: string) {
    return {
      orderId: order.id,
      orderNo: order.orderNo,
      status: order.status,
      amount: this.money(order),
      gateway: order.gateway,
      gatewayOrderId: order.gatewayOrderId,
      checkout:
        order.status === 'PENDING' && order.gatewayOrderId
          ? { keyId: this.razorpay.keyId, prefill: email ? { email } : undefined }
          : null,
    };
  }

  async get(id: string, actor: Actor) {
    const order = await this.prisma.order.findUnique({
      where: { id },
      include: { items: true },
    });
    if (!order) throw new NotFoundException('Order not found');
    if (order.userId !== actor.id && !actor.roles.includes('ADMIN') && !actor.roles.includes('SUPER_ADMIN')) {
      throw new ForbiddenException('Not your order');
    }
    return {
      orderId: order.id,
      orderNo: order.orderNo,
      status: order.status,
      amount: this.money(order),
      items: order.items.map((i) => ({
        courseId: i.courseId,
        title: i.title,
        unitPrice: Number(i.unitPrice),
      })),
    };
  }

  async invoice(id: string, actor: Actor) {
    const order = await this.prisma.order.findUnique({
      where: { id },
      include: { invoices: true },
    });
    if (!order) throw new NotFoundException('Order not found');
    if (order.userId !== actor.id && !actor.roles.includes('ADMIN') && !actor.roles.includes('SUPER_ADMIN')) {
      throw new ForbiddenException('Not your order');
    }
    const inv = order.invoices[0];
    if (!inv) throw new NotFoundException('Invoice not issued yet');
    return {
      invoiceNo: inv.invoiceNo,
      issuedAt: inv.issuedAt,
      gstin: inv.gstin,
      hsnSac: inv.hsnSac,
      taxableValue: Number(inv.taxableValue),
      cgst: Number(inv.cgst),
      sgst: Number(inv.sgst),
      igst: Number(inv.igst),
      total: Number(inv.total),
      // pdfUrl is populated once the invoice-render worker job completes (Phase 10).
      pdfReady: !!inv.pdfS3Key,
    };
  }

  async cancel(id: string, actor: Actor) {
    const order = await this.prisma.order.findUnique({ where: { id } });
    if (!order) throw new NotFoundException('Order not found');
    if (order.userId !== actor.id) throw new ForbiddenException('Not your order');
    if (order.status !== 'PENDING') {
      throw new BadRequestException('Only PENDING orders can be cancelled');
    }
    await this.prisma.order.update({ where: { id }, data: { status: 'CANCELLED' } });
    return { orderId: id, status: 'CANCELLED' };
  }
}
