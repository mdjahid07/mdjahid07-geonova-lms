import { Body, Controller, Get, Param, Post } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import {
  AuthUser,
  CurrentUser,
} from '../../common/decorators/current-user.decorator';
import { DashboardService } from './services/dashboard.service';
import { StudySessionsService } from './services/study-sessions.service';
import { StartStudySessionDto } from './dto/dashboard.dto';

@ApiTags('dashboard')
@ApiBearerAuth()
@Controller('v1')
export class DashboardController {
  constructor(
    private readonly dashboard: DashboardService,
    private readonly study: StudySessionsService,
  ) {}

  @Get('dashboard')
  student(@CurrentUser() user: AuthUser) {
    return this.dashboard.student(user.id);
  }

  @Post('study-sessions/start')
  start(@Body() dto: StartStudySessionDto, @CurrentUser() user: AuthUser) {
    return this.study.start(user.id, dto.courseId);
  }

  @Post('study-sessions/:id/end')
  end(@Param('id') id: string, @CurrentUser() user: AuthUser) {
    return this.study.end(id, user.id);
  }
}
