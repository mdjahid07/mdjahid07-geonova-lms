import { Module } from '@nestjs/common';
import { CategoriesController } from './categories.controller';
import { CoursesController } from './courses.controller';
import { ModulesController } from './modules.controller';
import { LessonsController } from './lessons.controller';
import { CategoriesService } from './services/categories.service';
import { CoursesService } from './services/courses.service';
import { ModulesService } from './services/modules.service';
import { LessonsService } from './services/lessons.service';
import { ReviewsService } from './services/reviews.service';
import { CourseOwnershipGuard } from './guards/course-ownership.guard';

@Module({
  controllers: [
    CategoriesController,
    CoursesController,
    ModulesController,
    LessonsController,
  ],
  providers: [
    CategoriesService,
    CoursesService,
    ModulesService,
    LessonsService,
    ReviewsService,
    CourseOwnershipGuard,
  ],
  exports: [CoursesService],
})
export class CatalogModule {}
