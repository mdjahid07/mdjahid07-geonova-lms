import {
  Body,
  Controller,
  Get,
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
import { RolesGuard } from '../../common/guards/roles.guard';
import { AssignmentsService } from './services/assignments.service';
import { SubmissionsService } from './services/submissions.service';
import {
  CreateAssignmentDto,
  CreateSubmissionDto,
  GradeSubmissionDto,
} from './dto/assessment.dto';

@ApiTags('assessment')
@ApiBearerAuth()
@Controller('v1')
export class AssessmentController {
  constructor(
    private readonly assignments: AssignmentsService,
    private readonly submissions: SubmissionsService,
  ) {}

  // ---- assignments ----
  @UseGuards(RolesGuard)
  @Roles('INSTRUCTOR', 'ADMIN', 'SUPER_ADMIN')
  @Post('courses/:id/assignments')
  createAssignment(
    @Param('id') courseId: string,
    @Body() dto: CreateAssignmentDto,
    @CurrentUser() user: AuthUser,
  ) {
    return this.assignments.create(courseId, dto, user);
  }

  @Get('courses/:id/assignments')
  list(@Param('id') courseId: string, @CurrentUser() user: AuthUser) {
    return this.assignments.listByCourse(courseId, user.id, user.roles);
  }

  @Get('assignments/:id')
  get(@Param('id') id: string, @CurrentUser() user: AuthUser) {
    return this.assignments.get(id, user.id, user.roles);
  }

  // ---- submissions ----
  @Post('assignments/:id/submissions')
  createSubmission(
    @Param('id') assignmentId: string,
    @Body() dto: CreateSubmissionDto,
    @CurrentUser() user: AuthUser,
  ) {
    return this.submissions.create(assignmentId, dto, user);
  }

  @Post('submissions/:id/submit')
  submit(@Param('id') id: string, @CurrentUser() user: AuthUser) {
    return this.submissions.submit(id, user);
  }

  @Get('submissions/:id')
  getSubmission(@Param('id') id: string, @CurrentUser() user: AuthUser) {
    return this.submissions.get(id, user);
  }

  // ---- instructor grading ----
  @UseGuards(RolesGuard)
  @Roles('INSTRUCTOR', 'ADMIN', 'SUPER_ADMIN')
  @Get('instructor/grading-queue')
  queue(@CurrentUser() user: AuthUser) {
    return this.submissions.gradingQueue(user);
  }

  @UseGuards(RolesGuard)
  @Roles('INSTRUCTOR', 'ADMIN', 'SUPER_ADMIN')
  @Post('submissions/:id/grade')
  grade(
    @Param('id') id: string,
    @Body() dto: GradeSubmissionDto,
    @CurrentUser() user: AuthUser,
  ) {
    return this.submissions.grade(id, dto, user);
  }
}
