import {
  Body,
  Controller,
  Get,
  Headers,
  Param,
  Post,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import {
  AuthUser,
  CurrentUser,
} from '../../common/decorators/current-user.decorator';
import { Roles } from '../../common/decorators/roles.decorator';
import { RequirePermission } from '../../common/decorators/permissions.decorator';
import { RolesGuard } from '../../common/guards/roles.guard';
import { PermissionsGuard } from '../../common/guards/permissions.guard';
import { OrdersService } from './services/orders.service';
import { CouponsService } from './services/coupons.service';
import { RefundsService } from './services/refunds.service';
import {
  CreateOrderDto,
  RefundOrderDto,
  ValidateCouponDto,
} from './dto/payments.dto';

@ApiTags('payments')
@ApiBearerAuth()
@Controller('v1')
export class OrdersController {
  constructor(
    private readonly orders: OrdersService,
    private readonly coupons: CouponsService,
    private readonly refunds: RefundsService,
  ) {}

  @Post('coupons/validate')
  validateCoupon(@Body() dto: ValidateCouponDto, @CurrentUser() user: AuthUser) {
    return this.coupons.validate(dto.code, dto.courseIds, user.id);
  }

  @Post('orders')
  create(
    @Body() dto: CreateOrderDto,
    @CurrentUser() user: AuthUser,
    @Headers('idempotency-key') idempotencyKey: string,
  ) {
    return this.orders.create(dto, user, idempotencyKey);
  }

  @Get('orders/:id')
  get(@Param('id') id: string, @CurrentUser() user: AuthUser) {
    return this.orders.get(id, user);
  }

  @Post('orders/:id/cancel')
  cancel(@Param('id') id: string, @CurrentUser() user: AuthUser) {
    return this.orders.cancel(id, user);
  }

  @Get('orders/:id/invoice')
  invoice(@Param('id') id: string, @CurrentUser() user: AuthUser) {
    return this.orders.invoice(id, user);
  }

  @UseGuards(RolesGuard, PermissionsGuard)
  @Roles('ADMIN', 'SUPER_ADMIN')
  @RequirePermission('payment:refund')
  @Post('orders/:id/refund')
  refund(
    @Param('id') id: string,
    @Body() dto: RefundOrderDto,
    @CurrentUser() user: AuthUser,
    @Headers('x-approved-by') approvedBy: string,
  ) {
    return this.refunds.refundOrder(id, user, {
      amount: dto.amount,
      reason: dto.reason,
      approvedBy,
    });
  }
}
