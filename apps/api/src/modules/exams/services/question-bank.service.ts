import { ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../../../database/prisma.service';
import { CoursesService } from '../../catalog/services/courses.service';
import { CreateBankDto, CreateQuestionDto } from '../dto/exams.dto';

interface Actor {
  id: string;
  roles: string[];
}

@Injectable()
export class QuestionBankService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly courses: CoursesService,
  ) {}

  async createBank(dto: CreateBankDto, actor: Actor) {
    if (dto.courseId) await this.courses.assertCourseActor(dto.courseId, actor);
    return this.prisma.questionBank.create({
      data: { name: dto.name, courseId: dto.courseId, ownerId: actor.id },
    });
  }

  async addQuestion(bankId: string, dto: CreateQuestionDto, actor: Actor) {
    const bank = await this.prisma.questionBank.findUnique({ where: { id: bankId } });
    if (!bank) throw new NotFoundException('Bank not found');
    await this.assertBankOwner(bank, actor);

    // Normalize FILL_BLANK accepted answers for case/space-insensitive matching.
    const correctText = (dto.correctText ?? []).map((s) => this.normalize(s));

    return this.prisma.question.create({
      data: {
        bankId,
        type: dto.type as any,
        stemMd: dto.stemMd,
        difficulty: dto.difficulty,
        bloomLevel: dto.bloomLevel,
        tags: dto.tags ?? [],
        defaultMarks: dto.defaultMarks ?? 1,
        negativeMarks: dto.negativeMarks ?? 0,
        options: dto.options ?? undefined,
        correctText,
        modelAnswerMd: dto.modelAnswerMd,
        autogradeConfig: dto.autogradeConfig ?? undefined,
        explanationMd: dto.explanationMd,
        createdBy: actor.id,
      },
    });
  }

  async listQuestions(bankId: string, actor: Actor) {
    const bank = await this.prisma.questionBank.findUnique({ where: { id: bankId } });
    if (!bank) throw new NotFoundException('Bank not found');
    await this.assertBankOwner(bank, actor);
    return this.prisma.question.findMany({
      where: { bankId, isActive: true },
      orderBy: { createdAt: 'desc' },
    });
  }

  private normalize(s: string): string {
    return s.trim().toLowerCase().replace(/\s+/g, ' ');
  }

  private async assertBankOwner(bank: any, actor: Actor) {
    if (actor.roles.includes('ADMIN') || actor.roles.includes('SUPER_ADMIN')) return;
    if (bank.ownerId === actor.id) return;
    if (bank.courseId) {
      await this.courses.assertCourseActor(bank.courseId, actor);
      return;
    }
    throw new ForbiddenException('Not your question bank');
  }
}
