import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { EventEmitter2 } from '@nestjs/event-emitter';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../../database/prisma.service';
import { slugify } from '@geonova/utils';
import {
  CourseQueryDto,
  CreateCourseDto,
  UpdateCourseDto,
} from '../dto/catalog.dto';

interface Actor {
  id: string;
  roles: string[];
}

@Injectable()
export class CoursesService {
  async studio(actor:Actor){
    const all=actor.roles.some(r=>["ADMIN","SUPER_ADMIN"].includes(r));
    const rows=await this.prisma.course.findMany({where:{deletedAt:null,...(all?{}:{ownerId:actor.id})},orderBy:{createdAt:"desc"},include:{modules:{orderBy:{sortOrder:"asc"},include:{lessons:{where:{deletedAt:null},orderBy:{sortOrder:"asc"}}}}}});
    return rows.map(c=>this.detail(c,{includeUnpublishedContent:true}));
  }
  constructor(
    private readonly prisma: PrismaService,
    private readonly events: EventEmitter2,
  ) {}

  // ---- response mappers (BigInt paise → number; never leak internals) ----
  private card(c: any) {
    return {
      id: c.id,
      slug: c.slug,
      title: c.title,
      subtitle: c.subtitle,
      level: c.level,
      mode: c.mode,
      thumbnailUrl: c.thumbnailUrl,
      priceAmount: Number(c.priceAmount),
      mrpAmount: c.mrpAmount != null ? Number(c.mrpAmount) : null,
      priceCurrency: c.priceCurrency,
      ratingAvg: c.ratingAvg != null ? Number(c.ratingAvg) : 0,
      ratingCount: c.ratingCount ?? 0,
      enrollmentCount: c.enrollmentCount ?? 0,
      durationMinutes: c.durationMinutes ?? 0,
      lessonCount: c.lessonCount ?? 0,
      status: c.status,
      category: c.category
        ? { slug: c.category.slug, name: c.category.name }
        : null,
      owner: c.owner ? { id: c.owner.id, fullName: c.owner.fullName } : undefined,
    };
  }

  private detail(c: any, opts: { includeUnpublishedContent: boolean }) {
    const modules = (c.modules ?? []).map((m: any) => ({
      id: m.id,
      title: m.title,
      description: m.description,
      sortOrder: m.sortOrder,
      unlockAfterDays: m.unlockAfterDays,
      lessons: (m.lessons ?? []).map((l: any) => ({
        id: l.id,
        title: l.title,
        type: l.type,
        sortOrder: l.sortOrder,
        isPreview: l.isPreview,
        durationSec: l.durationSec,
        // Non-preview lesson bodies are withheld in the public catalog view.
        ...(opts.includeUnpublishedContent || l.isPreview
          ? { contentMd: l.contentMd, videoId: l.videoId, externalUrl: l.externalUrl }
          : {}),
      })),
    }));
    return {
      ...this.card(c),
      description: c.description,
      outcomes: c.outcomes,
      prerequisites: c.prerequisites,
      softwareRequired: c.softwareRequired,
      publishedAt: c.publishedAt,
      modules,
    };
  }

  // ---- public listing ----
  async list(q: CourseQueryDto) {
    const limit = q.limit ?? 12;
    const page = q.page ?? 1;
    const where: Prisma.CourseWhereInput = {
      status: 'PUBLISHED',
      deletedAt: null,
      ...(q.category ? { category: { slug: q.category } } : {}),
      ...(q.level ? { level: q.level } : {}),
      ...(q.mode ? { mode: q.mode } : {}),
      ...(q.priceMax != null ? { priceAmount: { lte: BigInt(q.priceMax) } } : {}),
      ...(q.q
        ? {
            OR: [
              { title: { contains: q.q, mode: 'insensitive' } },
              { subtitle: { contains: q.q, mode: 'insensitive' } },
            ],
          }
        : {}),
    };
    const orderBy: Prisma.CourseOrderByWithRelationInput =
      q.sort === 'newest'
        ? { publishedAt: 'desc' }
        : q.sort === 'rating'
          ? { ratingAvg: 'desc' }
          : q.sort === 'price'
            ? { priceAmount: 'asc' }
            : { enrollmentCount: 'desc' }; // popular (default)

    const [items, total] = await Promise.all([
      this.prisma.course.findMany({
        where,
        orderBy,
        skip: (page - 1) * limit,
        take: limit,
        include: { category: true, owner: { select: { id: true, fullName: true } } },
      }),
      this.prisma.course.count({ where }),
    ]);
    return { items: items.map((c) => this.card(c)), total, page, limit };
  }

  // ---- public detail by slug ----
  async getBySlug(slug: string) {
    const course = await this.prisma.course.findFirst({
      where: { slug, status: 'PUBLISHED', deletedAt: null },
      include: {
        category: true,
        owner: { select: { id: true, fullName: true } },
        modules: {
          orderBy: { sortOrder: 'asc' },
          include: { lessons: { orderBy: { sortOrder: 'asc' }, where: { deletedAt: null } } },
        },
      },
    });
    if (!course) throw new NotFoundException('Course not found');
    return this.detail(course, { includeUnpublishedContent: false });
  }

  // ---- ownership assertion (reused by module/lesson services) ----
  async assertCourseActor(courseId: string, actor: Actor): Promise<void> {
    if (actor.roles.includes('ADMIN') || actor.roles.includes('SUPER_ADMIN')) return;
    const course = await this.prisma.course.findFirst({
      where: { id: courseId, deletedAt: null },
      select: { ownerId: true, instructors: { select: { userId: true } } },
    });
    if (!course) throw new NotFoundException('Course not found');
    const allowed =
      course.ownerId === actor.id ||
      course.instructors.some((i) => i.userId === actor.id);
    if (!allowed) throw new ForbiddenException('You do not own this course');
  }

  // ---- create (INSTRUCTOR) ----
  async create(dto: CreateCourseDto, actor: Actor) {
    const base = slugify(dto.title);
    if (!base) throw new BadRequestException("Use at least one Latin letter or digit in the title");
    // Ensure slug uniqueness.
    let slug = base;
    for (let n = 1; await this.prisma.course.findUnique({ where: { slug } }); n++) {
      slug = `${base}-${n}`;
    }
    const course = await this.prisma.course.create({
      data: {
        slug,
        title: dto.title,
        subtitle: dto.subtitle,
        description: dto.description,
        categoryId: dto.categoryId,
        ownerId: actor.id,
        level: (dto.level as any) ?? 'BEGINNER',
        mode: (dto.mode as any) ?? 'SELF_PACED',
        priceAmount: BigInt(dto.priceAmount ?? 0),
        mrpAmount: dto.mrpAmount != null ? BigInt(dto.mrpAmount) : null,
        outcomes: dto.outcomes ?? [],
        prerequisites: dto.prerequisites ?? [],
        softwareRequired: dto.softwareRequired ?? [],
        status: 'DRAFT',
      },
      include: { category: true, owner: { select: { id: true, fullName: true } } },
    });
    return this.card(course);
  }

  // ---- update (owner/ADMIN) ----
  async update(id: string, dto: UpdateCourseDto, actor: Actor) {
    await this.assertCourseActor(id, actor);
    const course = await this.prisma.course.update({
      where: { id },
      data: {
        title: dto.title,
        subtitle: dto.subtitle,
        description: dto.description,
        categoryId: dto.categoryId,
        level: dto.level as any,
        mode: dto.mode as any,
        thumbnailUrl: dto.thumbnailUrl,
        promoVideoUrl: dto.promoVideoUrl,
        priceAmount: dto.priceAmount != null ? BigInt(dto.priceAmount) : undefined,
        mrpAmount: dto.mrpAmount != null ? BigInt(dto.mrpAmount) : undefined,
        outcomes: dto.outcomes,
        prerequisites: dto.prerequisites,
        softwareRequired: dto.softwareRequired,
      },
      include: { category: true, owner: { select: { id: true, fullName: true } } },
    });
    return this.card(course);
  }

  // ---- publish workflow ----
  async submitForReview(id: string, actor: Actor) {
    await this.assertCourseActor(id, actor);
    const course = await this.prisma.course.findUniqueOrThrow({ where: { id } });
    if (course.status !== 'DRAFT') {
      throw new BadRequestException(`Only DRAFT courses can be submitted (is ${course.status})`);
    }
    const lessonCount = await this.prisma.lesson.count({
      where: { courseId: id, deletedAt: null },
    });
    if (lessonCount === 0) {
      throw new BadRequestException('A course needs at least one lesson before review');
    }
    const updated = await this.prisma.course.update({
      where: { id },
      data: { status: 'IN_REVIEW' },
    });
    this.events.emit('course.submitted_for_review', { courseId: id });
    return { id: updated.id, status: updated.status };
  }

  /** ADMIN + course:publish permission (enforced at controller). */
  async publish(id: string) {
    const course = await this.prisma.course.findUniqueOrThrow({ where: { id } });
    if (course.status !== 'IN_REVIEW') {
      throw new BadRequestException(`Only IN_REVIEW courses can be published (is ${course.status})`);
    }
    const updated = await this.prisma.course.update({
      where: { id },
      data: { status: 'PUBLISHED', publishedAt: new Date() },
    });
    // Invalidates catalog cache (Phase: caching); notifies followers/analytics.
    this.events.emit('course.published', { courseId: id, slug: updated.slug });
    return { id: updated.id, status: updated.status, publishedAt: updated.publishedAt };
  }

  /** Recomputes denormalized lesson_count + duration for a course. */
  async recomputeRollups(courseId: string): Promise<void> {
    const agg = await this.prisma.lesson.aggregate({
      where: { courseId, deletedAt: null },
      _count: { _all: true },
      _sum: { durationSec: true },
    });
    await this.prisma.course.update({
      where: { id: courseId },
      data: {
        lessonCount: agg._count._all,
        durationMinutes: Math.round((agg._sum.durationSec ?? 0) / 60),
      },
    });
  }
}
