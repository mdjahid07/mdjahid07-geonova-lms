import { Body, Controller, Param, Post, UseGuards } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { Public } from '../../common/decorators/public.decorator';
import { InternalKeyGuard } from '../../common/guards/internal-key.guard';
import { SubmissionsService } from './services/submissions.service';
import { AutoGradedDto } from './dto/assessment.dto';

/** geo-worker callback for GIS auto-grade results (Phase 8). */
@ApiTags('internal')
@Public()
@UseGuards(InternalKeyGuard)
@Controller('v1/internal/submissions')
export class InternalAssessmentController {
  constructor(private readonly submissions: SubmissionsService) {}

  @Post(':id/auto-graded')
  autoGraded(@Param('id') id: string, @Body() dto: AutoGradedDto) {
    return this.submissions.markAutoGraded(id, dto);
  }
}
