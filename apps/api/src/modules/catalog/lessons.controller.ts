import { Body, Controller, Delete, Param, Patch } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import {
  AuthUser,
  CurrentUser,
} from '../../common/decorators/current-user.decorator';
import { LessonsService } from './services/lessons.service';
import { UpdateLessonDto } from './dto/catalog.dto';

// NOTE: gated lesson *content* fetch + signed video playback arrive in Phase 3
// (media) behind the EnrolledGuard. This controller is authoring-only.
@ApiTags('catalog')
@ApiBearerAuth()
@Controller('v1/lessons')
export class LessonsController {
  constructor(private readonly lessons: LessonsService) {}

  @Patch(':id')
  update(
    @Param('id') id: string,
    @Body() dto: UpdateLessonDto,
    @CurrentUser() user: AuthUser,
  ) {
    return this.lessons.update(id, dto, user);
  }

  @Delete(':id')
  remove(@Param('id') id: string, @CurrentUser() user: AuthUser) {
    return this.lessons.remove(id, user);
  }
}
