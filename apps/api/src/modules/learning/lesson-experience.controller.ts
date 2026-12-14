import {
  Body,
  Controller,
  Get,
  HttpCode,
  Post,
  Req,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { Request } from 'express';
import { EnrolledGuard } from './guards/enrolled.guard';
import { GatedEnrollment, GatedLesson } from './decorators/gated.decorators';
import { CurrentUser, AuthUser } from '../../common/decorators/current-user.decorator';
import { MediaService } from '../media/media.service';
import { ProgressService } from './services/progress.service';
import { HeartbeatDto } from './dto/learning.dto';

type Lesson = {
  id: string;
  title: string;
  type: string;
  contentMd: string | null;
  attachmentUrl: string | null;
  externalUrl: string | null;
  videoProvider: string | null;
  videoId: string | null;
  durationSec: number | null;
  courseId: string;
};
type Enrollment = { id: string } | null;

@ApiTags('learning')
@ApiBearerAuth()
@UseGuards(EnrolledGuard)
@Controller('v1/lessons')
export class LessonExperienceController {
  constructor(
    private readonly media: MediaService,
    private readonly progress: ProgressService,
  ) {}

  @Get(':id')
  content(@GatedLesson() lesson: Lesson) {
    // Gated content payload. Video body is delivered via the playback token.
    return {
      id: lesson.id, courseId: lesson.courseId,
      title: lesson.title,
      type: lesson.type,
      contentMd: lesson.contentMd,
      attachmentUrl: lesson.attachmentUrl,
      externalUrl: lesson.externalUrl,
      durationSec: lesson.durationSec,
      hasVideo: !!lesson.videoId,
    };
  }

  @HttpCode(200)
  @Post(':id/playback')
  async playback(
    @GatedLesson() lesson: Lesson,
    @GatedEnrollment() enrollment: Enrollment,
    @CurrentUser() user: AuthUser,
    @Req() req: Request,
  ) {
    const resume = await this.progress.getResumePosition(enrollment, lesson.id);
    return this.media.mintPlayback({
      userId: user.id,
      userEmail: user.email,
      ip: req.ip ?? '0.0.0.0',
      lesson,
      resumePositionSec: resume,
    });
  }

  @HttpCode(200)
  @Post(':id/progress')
  heartbeat(
    @GatedLesson() lesson: Lesson,
    @GatedEnrollment() enrollment: Enrollment,
    @Body() dto: HeartbeatDto,
  ) {
    return this.progress.heartbeat(enrollment, lesson, dto);
  }

  @HttpCode(200)
  @Post(':id/complete')
  complete(
    @GatedLesson() lesson: Lesson,
    @GatedEnrollment() enrollment: Enrollment,
  ) {
    return this.progress.complete(enrollment, lesson);
  }
}
