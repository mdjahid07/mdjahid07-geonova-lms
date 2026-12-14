import { Module } from '@nestjs/common';
import { CatalogModule } from '../catalog/catalog.module';
import { AssessmentController } from './assessment.controller';
import { InternalAssessmentController } from './internal-assessment.controller';
import { AssignmentsService } from './services/assignments.service';
import { SubmissionsService } from './services/submissions.service';
import { InternalKeyGuard } from '../../common/guards/internal-key.guard';

@Module({
  imports: [CatalogModule], // reuse CoursesService.assertCourseActor
  controllers: [AssessmentController, InternalAssessmentController],
  providers: [AssignmentsService, SubmissionsService, InternalKeyGuard],
  exports: [SubmissionsService],
})
export class AssessmentModule {}
