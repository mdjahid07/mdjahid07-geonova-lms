import {
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { PrismaService } from '../../../database/prisma.service';
import { CoursesService } from '../../catalog/services/courses.service';
import { CreateAssignmentDto } from '../dto/assessment.dto';

interface Actor {
  id: string;
  roles: string[];
}

@Injectable()
export class AssignmentsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly courses: CoursesService,
  ) {}

  async create(courseId: string, dto: CreateAssignmentDto, actor: Actor) {
    await this.courses.assertCourseActor(courseId, actor);
    return this.prisma.assignment.create({
      data: {
        courseId,
        lessonId: dto.lessonId,
        title: dto.title,
        instructionsMd: dto.instructionsMd,
        maxScore: dto.maxScore ?? 100,
        weightPct: dto.weightPct ?? 0,
        dueAt: dto.dueAt ? new Date(dto.dueAt) : null,
        maxAttempts: dto.maxAttempts ?? 3,
        requiredFiles: dto.requiredFiles ?? [],
        autogradeConfig: dto.autogradeConfig ?? null,
        answerKeyDatasetId: dto.answerKeyDatasetId,
        rubric: dto.rubric ?? [],
      },
    });
  }

  async listByCourse(courseId: string, userId: string, roles: string[]) {
    await this.assertCourseAccess(courseId, userId, roles);
    const rows = await this.prisma.assignment.findMany({
      where: { courseId },
      orderBy: { createdAt: 'asc' },
    });
    return rows.map((a) => this.publicView(a));
  }

  async get(id: string, userId: string, roles: string[]) {
    const a = await this.prisma.assignment.findUnique({ where: { id } });
    if (!a) throw new NotFoundException('Assignment not found');
    await this.assertCourseAccess(a.courseId, userId, roles);
    return this.publicView(a, true);
  }

  private publicView(a: any, full = false) {
    return {
      id: a.id,
      courseId: a.courseId,
      lessonId: a.lessonId,
      title: a.title,
      instructionsMd: a.instructionsMd,
      maxScore: Number(a.maxScore),
      weightPct: Number(a.weightPct ?? 0),
      dueAt: a.dueAt,
      maxAttempts: a.maxAttempts,
      requiredFiles: a.requiredFiles,
      rubric: a.rubric,
      // autograde_config + answer key are never exposed to learners.
      ...(full ? {} : {}),
    };
  }

  /** Enrolled learner OR course instructor/admin may view assignments. */
  private async assertCourseAccess(courseId: string, userId: string, roles: string[]) {
    if (roles.includes('ADMIN') || roles.includes('SUPER_ADMIN')) return;
    const [enrollment, course] = await Promise.all([
      this.prisma.enrollment.findFirst({
        where: { userId, courseId, status: { in: ['ACTIVE', 'COMPLETED'] } },
      }),
      this.prisma.course.findUnique({
        where: { id: courseId },
        select: { ownerId: true, instructors: { select: { userId: true } } },
      }),
    ]);
    const isInstructor =
      course?.ownerId === userId ||
      course?.instructors.some((i) => i.userId === userId);
    if (!enrollment && !isInstructor) {
      throw new ForbiddenException('Enroll in this course to view assignments');
    }
  }
}
