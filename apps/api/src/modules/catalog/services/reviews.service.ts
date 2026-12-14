import {
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { PrismaService } from '../../../database/prisma.service';
import { CreateReviewDto } from '../dto/catalog.dto';

@Injectable()
export class ReviewsService {
  constructor(private readonly prisma: PrismaService) {}

  async listByCourseSlug(slug: string, page = 1, limit = 20) {
    const course = await this.prisma.course.findUnique({
      where: { slug },
      select: { id: true },
    });
    if (!course) throw new NotFoundException('Course not found');
    const [items, total] = await Promise.all([
      this.prisma.review.findMany({
        where: { courseId: course.id },
        orderBy: { createdAt: 'desc' },
        skip: (page - 1) * limit,
        take: limit,
        include: { user: { select: { fullName: true, avatarUrl: true } } },
      }),
      this.prisma.review.count({ where: { courseId: course.id } }),
    ]);
    return {
      items: items.map((r) => ({
        id: r.id,
        rating: r.rating,
        title: r.title,
        body: r.body,
        isVerifiedPurchase: r.isVerifiedPurchase,
        createdAt: r.createdAt,
        author: r.user.fullName,
        avatarUrl: r.user.avatarUrl,
      })),
      total,
    };
  }

  /**
   * Verified-purchase only: the actor must hold an active/completed enrollment
   * in the course. Enrollment lives in another module's table, so we check it
   * with a scoped raw query rather than importing its repository.
   */
  async create(courseId: string, userId: string, dto: CreateReviewDto) {
    const course = await this.prisma.course.findFirst({
      where: { id: courseId, deletedAt: null },
      select: { id: true },
    });
    if (!course) throw new NotFoundException('Course not found');

    const enrolled = await this.prisma.$queryRaw<{ ok: boolean }[]>`
      SELECT EXISTS(
        SELECT 1 FROM lms.enrollments
        WHERE user_id = ${userId}::uuid
          AND course_id = ${courseId}::uuid
          AND status IN ('ACTIVE','COMPLETED')
      ) AS ok`;
    if (!enrolled[0]?.ok) {
      throw new ForbiddenException('Only enrolled learners can review this course');
    }

    const review = await this.prisma.review.upsert({
      where: { courseId_userId: { courseId, userId } },
      create: {
        courseId,
        userId,
        rating: dto.rating,
        title: dto.title,
        body: dto.body,
        isVerifiedPurchase: true,
      },
      update: { rating: dto.rating, title: dto.title, body: dto.body },
    });

    await this.recomputeCourseRating(courseId);
    return review;
  }

  private async recomputeCourseRating(courseId: string): Promise<void> {
    const agg = await this.prisma.review.aggregate({
      where: { courseId },
      _avg: { rating: true },
      _count: { _all: true },
    });
    await this.prisma.course.update({
      where: { id: courseId },
      data: {
        ratingAvg: agg._avg.rating ?? 0,
        ratingCount: agg._count._all,
      },
    });
  }
}
