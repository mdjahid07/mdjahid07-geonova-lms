import { Module } from '@nestjs/common';
import { MediaModule } from '../media/media.module';
import { EnrollmentsController } from './enrollments.controller';
import { LessonExperienceController } from './lesson-experience.controller';
import { EnrollmentsService } from './services/enrollments.service';
import { ProgressService } from './services/progress.service';
import { EnrolledGuard } from './guards/enrolled.guard';

@Module({
  imports: [MediaModule],
  controllers: [EnrollmentsController, LessonExperienceController],
  providers: [EnrollmentsService, ProgressService, EnrolledGuard],
  exports: [EnrollmentsService],
})
export class LearningModule {}
