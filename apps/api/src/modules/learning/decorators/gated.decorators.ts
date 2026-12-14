import { createParamDecorator, ExecutionContext } from '@nestjs/common';

/** The lesson resolved by EnrolledGuard. */
export const GatedLesson = createParamDecorator(
  (_data, ctx: ExecutionContext) => ctx.switchToHttp().getRequest().lesson,
);

/** The enrollment resolved by EnrolledGuard (null for privileged previewers). */
export const GatedEnrollment = createParamDecorator(
  (_data, ctx: ExecutionContext) => ctx.switchToHttp().getRequest().enrollment,
);
