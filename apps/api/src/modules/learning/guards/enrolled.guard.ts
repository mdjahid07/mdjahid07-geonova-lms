import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { PrismaService } from '../../../database/prisma.service';

/**
 * Gates lesson content routes (/lessons/:id/**). A lesson URL is worthless
 * without an active enrollment (security spec 2.2). Passes for:
 *   - a learner with an ACTIVE/COMPLETED enrollment in the lesson's course,
 *   - the course owner / co-instructor (preview their own content),
 *   - ADMIN / SUPER_ADMIN.
 * Attaches req.lesson and req.enrollment for the handler.
 */
@Injectable()
export class EnrolledGuard implements CanActivate {
  constructor(private readonly prisma: PrismaService) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const req = context.switchToHttp().getRequest();
    const user = req.user;
    const lessonId = req.params.id;
    if (!user || !lessonId) throw new ForbiddenException();

    const lesson = await this.prisma.lesson.findFirst({
      where: { id: lessonId, deletedAt: null },
      include: { module:true,
        course: { select: { ownerId: true, instructors: { select: { userId: true } } } },
      },
    });
    if (!lesson) throw new NotFoundException('Lesson not found');
    req.lesson = lesson;

    const isPrivileged =
      user.roles?.includes('ADMIN') ||
      user.roles?.includes('SUPER_ADMIN') ||
      lesson.course.ownerId === user.id ||
      lesson.course.instructors.some((i: any) => i.userId === user.id);

    const enrollment = await this.prisma.enrollment.findFirst({
      where: {
        userId: user.id,
        courseId: lesson.courseId,
        status: { in: ['ACTIVE', 'COMPLETED'] },
      },
    });
    req.enrollment = enrollment;

    if (!enrollment && !isPrivileged) {
      throw new ForbiddenException('Enroll in this course to access its lessons');
    }
    if(enrollment&&!isPrivileged&&!lesson.isPreview){
      const m=lesson.module;
      if((m.unlockAt&&m.unlockAt.getTime()>Date.now())||enrollment.enrolledAt.getTime()+(m.unlockAfterDays??0)*86400000>Date.now())throw new ForbiddenException('Module is locked');
    }
    return true;
  }
}
