import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { PrismaService } from '../../../database/prisma.service';

/**
 * ABAC PolicyGuard (security spec 13.3, guard #3 — "the one everyone forgets").
 * Confirms the actor OWNS or co-instructs THIS course. ADMIN/SUPER_ADMIN pass.
 *
 * Resolves the course id from the route: prefers `:courseId`, then `:id`.
 * For module/lesson routes the services resolve the parent course and reuse
 * `assertCourseActor` — repo-level actor scoping, not post-filtering.
 */
@Injectable()
export class CourseOwnershipGuard implements CanActivate {
  constructor(private readonly prisma: PrismaService) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const req = context.switchToHttp().getRequest();
    const user = req.user;
    if (!user) throw new ForbiddenException();
    if (user.roles?.includes('ADMIN') || user.roles?.includes('SUPER_ADMIN')) {
      return true;
    }
    const courseId = req.params.courseId ?? req.params.id;
    if (!courseId) throw new ForbiddenException('No course in scope');

    const course = await this.prisma.course.findFirst({
      where: { id: courseId, deletedAt: null },
      select: {
        ownerId: true,
        instructors: { select: { userId: true } },
      },
    });
    if (!course) throw new NotFoundException('Course not found');

    const isOwner = course.ownerId === user.id;
    const isCo = course.instructors.some((i) => i.userId === user.id);
    if (!isOwner && !isCo) {
      throw new ForbiddenException('You do not own this course');
    }
    return true;
  }
}
