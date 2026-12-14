import { Body, Controller, Param, Patch, Post } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import {
  AuthUser,
  CurrentUser,
} from '../../common/decorators/current-user.decorator';
import { ModulesService } from './services/modules.service';
import { LessonsService } from './services/lessons.service';
import { CreateLessonDto, ReorderDto } from './dto/catalog.dto';

// Ownership is enforced inside the services (they resolve the parent course
// and call assertCourseActor) — repo-level actor scoping, not post-filtering.
@ApiTags('catalog')
@ApiBearerAuth()
@Controller('v1/modules')
export class ModulesController {
  constructor(
    private readonly modules: ModulesService,
    private readonly lessons: LessonsService,
  ) {}

  @Patch(':id/reorder')
  reorder(
    @Param('id') id: string,
    @Body() dto: ReorderDto,
    @CurrentUser() user: AuthUser,
  ) {
    return this.modules.reorder(id, dto.sortOrder, user);
  }

  @Post(':id/lessons')
  addLesson(
    @Param('id') id: string,
    @Body() dto: CreateLessonDto,
    @CurrentUser() user: AuthUser,
  ) {
    return this.lessons.create(id, dto, user);
  }
}
