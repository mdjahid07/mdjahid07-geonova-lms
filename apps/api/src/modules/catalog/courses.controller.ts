import {
  Body,
  Controller,
  Get,
  Param,
  Patch,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { Public } from '../../common/decorators/public.decorator';
import { Roles } from '../../common/decorators/roles.decorator';
import { RequirePermission } from '../../common/decorators/permissions.decorator';
import {
  AuthUser,
  CurrentUser,
} from '../../common/decorators/current-user.decorator';
import { RolesGuard } from '../../common/guards/roles.guard';
import { PermissionsGuard } from '../../common/guards/permissions.guard';
import { CourseOwnershipGuard } from './guards/course-ownership.guard';
import { CoursesService } from './services/courses.service';
import { ModulesService } from './services/modules.service';
import { ReviewsService } from './services/reviews.service';
import {
  CourseQueryDto,
  CreateCourseDto,
  CreateModuleDto,
  CreateReviewDto,
  UpdateCourseDto,
} from './dto/catalog.dto';

@ApiTags('catalog')
@ApiBearerAuth()
@Controller('v1/courses')
export class CoursesController {
  constructor(
    private readonly courses: CoursesService,
    private readonly modules: ModulesService,
    private readonly reviews: ReviewsService,
  ) {}

  @UseGuards(RolesGuard)
  @Roles("ADMIN","SUPER_ADMIN","INSTRUCTOR")
  @Get("studio/list")
  studio(@CurrentUser() user:AuthUser){return this.courses.studio(user)}

  // ---------- public ----------
  @Public()
  @Get()
  list(@Query() q: CourseQueryDto) {
    return this.courses.list(q);
  }

  @Public()
  @Get(':slug')
  detail(@Param('slug') slug: string) {
    return this.courses.getBySlug(slug);
  }

  @Public()
  @Get(':slug/reviews')
  reviewsList(@Param('slug') slug: string, @Query('page') page = '1') {
    return this.reviews.listByCourseSlug(slug, parseInt(page, 10) || 1);
  }

  // ---------- authoring ----------
  @UseGuards(RolesGuard)
  @Roles('INSTRUCTOR', 'ADMIN', 'SUPER_ADMIN')
  @Post()
  create(@Body() dto: CreateCourseDto, @CurrentUser() user: AuthUser) {
    return this.courses.create(dto, user);
  }

  @UseGuards(CourseOwnershipGuard)
  @Patch(':id')
  update(
    @Param('id') id: string,
    @Body() dto: UpdateCourseDto,
    @CurrentUser() user: AuthUser,
  ) {
    return this.courses.update(id, dto, user);
  }

  @UseGuards(CourseOwnershipGuard)
  @Post(':id/submit-review')
  submit(@Param('id') id: string, @CurrentUser() user: AuthUser) {
    return this.courses.submitForReview(id, user);
  }

  // ADMIN with the course:publish permission (ABAC ownership NOT required —
  // admins publish others' courses on purpose).
  @UseGuards(RolesGuard, PermissionsGuard)
  @Roles('ADMIN', 'SUPER_ADMIN')
  @RequirePermission('course:publish')
  @Post(':id/publish')
  publish(@Param('id') id: string) {
    return this.courses.publish(id);
  }

  @UseGuards(CourseOwnershipGuard)
  @Post(':id/modules')
  addModule(
    @Param('id') id: string,
    @Body() dto: CreateModuleDto,
    @CurrentUser() user: AuthUser,
  ) {
    return this.modules.create(id, dto, user);
  }

  // ---------- learner ----------
  @UseGuards(RolesGuard)
  @Roles('STUDENT', 'ADMIN', 'SUPER_ADMIN')
  @Post(':id/reviews')
  addReview(
    @Param('id') id: string,
    @Body() dto: CreateReviewDto,
    @CurrentUser() user: AuthUser,
  ) {
    return this.reviews.create(id, user.id, dto);
  }
}
