import { Module } from '@nestjs/common';
import { CatalogModule } from '../catalog/catalog.module';
import { ExamsController } from './exams.controller';
import { QuestionBankService } from './services/question-bank.service';
import { ExamsService } from './services/exams.service';
import { AttemptsService } from './services/attempts.service';
import { ProctorService } from './services/proctor.service';

@Module({
  imports: [CatalogModule], // CoursesService.assertCourseActor
  controllers: [ExamsController],
  providers: [QuestionBankService, ExamsService, AttemptsService, ProctorService],
  exports: [AttemptsService],
})
export class ExamsModule {}
