import { Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../../../database/prisma.service';
import { CoursesService } from './courses.service';
import { CreateLessonDto, UpdateLessonDto } from '../dto/catalog.dto';

interface Actor {
  id: string;
  roles: string[];
}

@Injectable()
export class LessonsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly courses: CoursesService,
  ) {}

  async create(moduleId: string, dto: CreateLessonDto, actor: Actor) {
    const mod = await this.prisma.module.findUnique({ where: { id: moduleId } });
    if (!mod) throw new NotFoundException('Module not found');
    await this.courses.assertCourseActor(mod.courseId, actor);

    const last = await this.prisma.lesson.findFirst({
      where: { moduleId },
      orderBy: { sortOrder: 'desc' },
      select: { sortOrder: true },
    });
    const sortOrder = dto.sortOrder ?? (last ? last.sortOrder + 1 : 0);

    const lesson = await this.prisma.lesson.create({
      data: {
        moduleId,
        courseId: mod.courseId, // denormalized for fast course-scoped queries
        title: dto.title,
        type: dto.type as any,
        isPreview: dto.isPreview ?? false,
        sortOrder,
        durationSec: dto.durationSec ?? 0,
        videoProvider: dto.videoProvider,
        videoId: dto.videoId,
        contentMd: dto.contentMd,
        attachmentUrl: dto.attachmentUrl,
        externalUrl: dto.externalUrl,
      },
    });
    await this.courses.recomputeRollups(mod.courseId);
    return lesson;
  }

  async update(lessonId: string, dto: UpdateLessonDto, actor: Actor) {
    const lesson = await this.prisma.lesson.findFirst({
      where: { id: lessonId, deletedAt: null },
    });
    if (!lesson) throw new NotFoundException('Lesson not found');
    await this.courses.assertCourseActor(lesson.courseId, actor);

    const updated = await this.prisma.lesson.update({
      where: { id: lessonId },
      data: {
        title: dto.title,
        type: dto.type as any,
        isPreview: dto.isPreview,
        durationSec: dto.durationSec,
        videoProvider: dto.videoProvider,
        videoId: dto.videoId,
        contentMd: dto.contentMd,
        attachmentUrl: dto.attachmentUrl,
        externalUrl: dto.externalUrl,
      },
    });
    await this.courses.recomputeRollups(lesson.courseId);
    return updated;
  }

  /** Soft delete (content must survive audit). */
  async remove(lessonId: string, actor: Actor) {
    const lesson = await this.prisma.lesson.findFirst({
      where: { id: lessonId, deletedAt: null },
    });
    if (!lesson) throw new NotFoundException('Lesson not found');
    await this.courses.assertCourseActor(lesson.courseId, actor);
    await this.prisma.lesson.update({
      where: { id: lessonId },
      data: { deletedAt: new Date() },
    });
    await this.courses.recomputeRollups(lesson.courseId);
    return { id: lessonId, deleted: true };
  }
}
