import { Controller, Get, Param, Post } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import {
  AuthUser,
  CurrentUser,
} from '../../common/decorators/current-user.decorator';
import { EnrollmentsService } from './services/enrollments.service';

@ApiTags('learning')
@ApiBearerAuth()
@Controller('v1')
export class EnrollmentsController {
  constructor(private readonly enrollments: EnrollmentsService) {}

  @Get('enrollments')
  mine(@CurrentUser() user: AuthUser) {
    return this.enrollments.listMine(user.id);
  }

  @Get('enrollments/:id')
  detail(@Param('id') id: string, @CurrentUser() user: AuthUser) {
    return this.enrollments.detail(id, user.id, user.roles);
  }

  @Get('enrollments/:id/certificate-eligibility')
  eligibility(@Param('id') id: string, @CurrentUser() user: AuthUser) {
    return this.enrollments.certificateEligibility(id, user.id, user.roles);
  }

  /** Free-tier enrollment. Paid enrollment is provisioned by the Phase 5 webhook. */
  @Post('courses/:id/enroll')
  enrollFree(@Param('id') courseId: string, @CurrentUser() user: AuthUser) {
    return this.enrollments.enrollFree(user.id, courseId);
  }
}
