import { Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../../../database/prisma.service';
import { CoursesService } from './courses.service';
import { CreateModuleDto } from '../dto/catalog.dto';

interface Actor {
  id: string;
  roles: string[];
}

@Injectable()
export class ModulesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly courses: CoursesService,
  ) {}

  async create(courseId: string, dto: CreateModuleDto, actor: Actor) {
    await this.courses.assertCourseActor(courseId, actor);
    // Default sort_order to append at the end.
    const last = await this.prisma.module.findFirst({
      where: { courseId },
      orderBy: { sortOrder: 'desc' },
      select: { sortOrder: true },
    });
    const sortOrder = dto.sortOrder ?? (last ? last.sortOrder + 1 : 0);
    return this.prisma.module.create({
      data: {
        courseId,
        title: dto.title,
        description: dto.description,
        sortOrder,
        unlockAfterDays: dto.unlockAfterDays,
      },
    });
  }

  /**
   * Reorders a module. Uses a transaction and a temporary negative slot to
   * respect the UNIQUE(course_id, sort_order) constraint during the swap.
   */
  async reorder(moduleId: string, newOrder: number, actor: Actor) {
    const mod = await this.prisma.module.findUnique({ where: { id: moduleId } });
    if (!mod) throw new NotFoundException('Module not found');
    await this.courses.assertCourseActor(mod.courseId, actor);
    if (mod.sortOrder === newOrder) return { id: moduleId, sortOrder: newOrder };

    await this.prisma.$transaction(async (tx) => {
      const occupant = await tx.module.findFirst({
        where: { courseId: mod.courseId, sortOrder: newOrder },
      });
      // Park the moving module out of the way first.
      await tx.module.update({ where: { id: moduleId }, data: { sortOrder: -1 } });
      if (occupant) {
        await tx.module.update({
          where: { id: occupant.id },
          data: { sortOrder: mod.sortOrder },
        });
      }
      await tx.module.update({ where: { id: moduleId }, data: { sortOrder: newOrder } });
    });
    return { id: moduleId, sortOrder: newOrder };
  }
}
