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
import { QuestionBankService } from './services/question-bank.service';
import { ExamsService } from './services/exams.service';
import { AttemptsService } from './services/attempts.service';
import { ProctorService } from './services/proctor.service';
import {
  CreateBankDto,
  CreateExamDto,
  CreateQuestionDto,
  GradeAttemptDto,
  SaveAnswersDto,
} from './dto/exams.dto';

@ApiTags('exams')
@ApiBearerAuth()
@Controller('v1')
export class ExamsController {
  constructor(
    private readonly banks: QuestionBankService,
    private readonly exams: ExamsService,
    private readonly attempts: AttemptsService,
    private readonly proctor: ProctorService,
  ) {}

  // ---- authoring (instructor) ----
  @UseGuards(RolesGuard)
  @Roles('INSTRUCTOR', 'ADMIN', 'SUPER_ADMIN')
  @Post('question-banks')
  createBank(@Body() dto: CreateBankDto, @CurrentUser() user: AuthUser) {
    return this.banks.createBank(dto, user);
  }

  @UseGuards(RolesGuard)
  @Roles('INSTRUCTOR', 'ADMIN', 'SUPER_ADMIN')
  @Post('question-banks/:id/questions')
  addQuestion(
    @Param('id') bankId: string,
    @Body() dto: CreateQuestionDto,
    @CurrentUser() user: AuthUser,
  ) {
    return this.banks.addQuestion(bankId, dto, user);
  }

  @UseGuards(RolesGuard)
  @Roles('INSTRUCTOR', 'ADMIN', 'SUPER_ADMIN')
  @Get('question-banks/:id/questions')
  listQuestions(@Param('id') bankId: string, @CurrentUser() user: AuthUser) {
    return this.banks.listQuestions(bankId, user);
  }

  @UseGuards(RolesGuard)
  @Roles('INSTRUCTOR', 'ADMIN', 'SUPER_ADMIN')
  @Post('courses/:id/exams')
  createExam(
    @Param('id') courseId: string,
    @Body() dto: CreateExamDto,
    @CurrentUser() user: AuthUser,
  ) {
    return this.exams.create(courseId, dto, user);
  }

  @UseGuards(RolesGuard)
  @Roles('INSTRUCTOR', 'ADMIN', 'SUPER_ADMIN')
  @Post('exams/:id/publish')
  publish(@Param('id') id: string, @CurrentUser() user: AuthUser) {
    return this.exams.publish(id, user);
  }

  @Get('courses/:id/exams')
  listExams(@Param('id') courseId: string, @CurrentUser() user: AuthUser) {
    return this.exams.listByCourse(courseId, user);
  }

  // ---- taking (learner) ----
  @Post('exams/:id/attempts')
  start(@Param('id') examId: string, @CurrentUser() user: AuthUser) {
    return this.attempts.start(examId, user);
  }

  @Get('attempts/:id')
  paper(@Param('id') id: string, @CurrentUser() user: AuthUser) {
    return this.attempts.getPaper(id, user);
  }

  @Post('attempts/:id/answers')
  save(
    @Param('id') id: string,
    @Body() dto: SaveAnswersDto,
    @CurrentUser() user: AuthUser,
  ) {
    return this.attempts.saveAnswers(id, dto, user);
  }

  @Post('attempts/:id/submit')
  submit(@Param('id') id: string, @CurrentUser() user: AuthUser) {
    return this.attempts.submit(id, user);
  }

  @Get('attempts/:id/result')
  result(@Param('id') id: string, @CurrentUser() user: AuthUser) {
    return this.attempts.result(id, user);
  }

  // ---- proctoring ----
  @Post('attempts/:id/proctor-events')
  proctorEvents(
    @Param('id') id: string,
    @Body('events') events: any[],
    @CurrentUser() user: AuthUser,
  ) {
    return this.proctor.ingest(id, events ?? [], user);
  }

  @UseGuards(RolesGuard)
  @Roles('ADMIN', 'SUPER_ADMIN')
  @Post('attempts/:id/void')
  void(@Param('id') id: string) {
    return this.proctor.void(id);
  }

  @UseGuards(RolesGuard)
  @Roles('INSTRUCTOR', 'ADMIN', 'SUPER_ADMIN')
  @Get('instructor/exams/:id/attempts')
  examAttempts(@Param('id') id: string, @CurrentUser() user: AuthUser) {
    return this.proctor.attemptsForExam(id, user);
  }

  // ---- grading (instructor) ----
  @UseGuards(RolesGuard)
  @Roles('INSTRUCTOR', 'ADMIN', 'SUPER_ADMIN')
  @Post('attempts/:id/grade')
  grade(
    @Param('id') id: string,
    @Body() dto: GradeAttemptDto,
    @CurrentUser() user: AuthUser,
  ) {
    return this.attempts.gradeManual(id, dto, user);
  }
}
