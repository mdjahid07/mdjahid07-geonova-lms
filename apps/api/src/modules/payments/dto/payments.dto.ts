import { Type } from 'class-transformer';
import {
  ArrayNotEmpty,
  IsArray,
  IsInt,
  IsOptional,
  IsString,
  Min,
  ValidateNested,
} from 'class-validator';

export class OrderItemDto {
  @IsString() courseId!: string;
}

export class CreateOrderDto {
  @IsArray()
  @ArrayNotEmpty()
  @ValidateNested({ each: true })
  @Type(() => OrderItemDto)
  items!: OrderItemDto[];

  @IsOptional() @IsString() couponCode?: string;
  @IsOptional() @IsString() billingState?: string; // state code, e.g. KA/MH
  @IsOptional() @IsString() gstin?: string;
}

export class ValidateCouponDto {
  @IsString() code!: string;
  @IsArray() @IsString({ each: true }) courseIds!: string[];
}

export class RefundOrderDto {
  @IsOptional() @IsInt() @Min(1) amount?: number; // paise; omit = full
  @IsOptional() @IsString() reason?: string;
}
