import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { PrismaService } from '../../../database/prisma.service';
import { CoursesService } from '../../catalog/services/courses.service';
import { CreateExamDto } from '../dto/exams.dto';

interface Actor {
  id: string;
  roles: string[];
}

@Injectable()
export class ExamsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly courses: CoursesService,
  ) {}

  async create(courseId: string, dto: CreateExamDto, actor: Actor) {
    await this.courses.assertCourseActor(courseId, actor);

    // total_marks: from fixed questions or blueprint (count*marks).
    let totalMarks = 0;
    if (dto.questions?.length) {
      totalMarks = dto.questions.reduce((s, q) => s + q.marks, 0);
    } else if (dto.blueprint?.length) {
      totalMarks = dto.blueprint.reduce(
        (s: number, b: any) => s + (b.count ?? 0) * (b.marks ?? 0),
        0,
      );
    } else {
      throw new BadRequestException('Provide either a blueprint or a fixed question list');
    }

    const exam = await this.prisma.exam.create({
      data: {
        courseId,
        title: dto.title,
        type: (dto.type as any) ?? 'QUIZ',
        instructionsMd: dto.instructionsMd,
        durationMinutes: dto.durationMinutes,
        totalMarks,
        passPercentage: dto.passPercentage ?? 60,
        maxAttempts: dto.maxAttempts ?? 1,
        negativeMarking: dto.negativeMarking ?? false,
        shuffleQuestions: dto.shuffleQuestions ?? true,
        shuffleOptions: dto.shuffleOptions ?? true,
        showCorrectAnswers: dto.showCorrectAnswers ?? false,
        availableFrom: dto.availableFrom ? new Date(dto.availableFrom) : null,
        availableTo: dto.availableTo ? new Date(dto.availableTo) : null,
        blueprint: dto.blueprint ?? undefined,
        status: 'DRAFT',
      },
    });

    if (dto.questions?.length) {
      // Validate blueprint sampling feasibility isn't needed for fixed papers.
      await this.prisma.examQuestion.createMany({
        data: dto.questions.map((q, i) => ({
          examId: exam.id,
          questionId: q.questionId,
          marks: q.marks,
          sortOrder: i,
        })),
      });
    } else {
      // Validate the bank has enough questions for each blueprint entry (≥5× is
      // recommended for good randomization — spec 13.5).
      for (const b of dto.blueprint!) {
        const available = await this.prisma.question.count({
          where: {
            bankId: b.bankId,
            isActive: true,
            ...(b.type ? { type: b.type } : {}),
            ...(b.difficulty ? { difficulty: b.difficulty } : {}),
            ...(b.tags?.length ? { tags: { hasSome: b.tags } } : {}),
          },
        });
        if (available < b.count) {
          throw new BadRequestException(
            `Blueprint needs ${b.count} questions but bank has ${available} matching`,
          );
        }
      }
    }

    return { examId: exam.id, totalMarks, status: exam.status };
  }

  async publish(examId: string, actor: Actor) {
    const exam = await this.prisma.exam.findUnique({ where: { id: examId } });
    if (!exam) throw new NotFoundException('Exam not found');
    await this.courses.assertCourseActor(exam.courseId, actor);
    await this.prisma.exam.update({ where: { id: examId }, data: { status: 'PUBLISHED' } });
    return { examId, status: 'PUBLISHED' };
  }

  async listByCourse(courseId: string, actor: Actor) {
    // Enrolled learners and instructors can list; learners see only PUBLISHED.
    const isInstructor = await this.isInstructor(courseId, actor);
    const exams = await this.prisma.exam.findMany({
      where: { courseId, ...(isInstructor ? {} : { status: 'PUBLISHED' }) },
      orderBy: { createdAt: 'asc' },
    });
    return exams.map((e) => ({
      id: e.id,
      title: e.title,
      type: e.type,
      durationMinutes: e.durationMinutes,
      totalMarks: Number(e.totalMarks),
      passPercentage: Number(e.passPercentage),
      maxAttempts: e.maxAttempts,
      status: e.status,
      availableFrom: e.availableFrom,
      availableTo: e.availableTo,
    }));
  }

  private async isInstructor(courseId: string, actor: Actor): Promise<boolean> {
    if (actor.roles.includes('ADMIN') || actor.roles.includes('SUPER_ADMIN')) return true;
    const c = await this.prisma.course.findUnique({
      where: { id: courseId },
      select: { ownerId: true, instructors: { select: { userId: true } } },
    });
    return c?.ownerId === actor.id || !!c?.instructors.some((i) => i.userId === actor.id);
  }
}
