import { Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../../database/prisma.service';
import { UpdateProfileDto } from './dto/users.dto';

@Injectable()
export class UsersService {
  constructor(private readonly prisma: PrismaService) {}

  private toProfile(u: any) {
    // Never return password_hash / mfa_secret to the client.
    return {
      id: u.id,
      email: u.email,
      fullName: u.fullName,
      phone: u.phone,
      avatarUrl: u.avatarUrl,
      bio: u.bio,
      country: u.country,
      state: u.state,
      city: u.city,
      locale: u.locale,
      timezone: u.timezone,
      status: u.status,
      roles: u.roles?.map((r: any) => r.role.code) ?? [],
      createdAt: u.createdAt,
    };
  }

  async getProfile(userId: string) {
    const user = await this.prisma.user.findFirst({
      where: { id: userId, deletedAt: null },
      include: { roles: { include: { role: true } } },
    });
    if (!user) throw new NotFoundException('User not found');
    return this.toProfile(user);
  }

  async updateProfile(userId: string, dto: UpdateProfileDto) {
    const user = await this.prisma.user.update({
      where: { id: userId },
      data: {
        fullName: dto.fullName,
        phone: dto.phone,
        bio: dto.bio,
        avatarUrl: dto.avatarUrl,
        state: dto.state,
        city: dto.city,
        locale: dto.locale,
        timezone: dto.timezone,
      },
      include: { roles: { include: { role: true } } },
    });
    return this.toProfile(user);
  }

  /** Admin: paginated user list. */
  async list(params: { skip: number; take: number; q?: string }) {
    const where = {
      deletedAt: null,
      ...(params.q
        ? {
            OR: [
              { email: { contains: params.q, mode: 'insensitive' as const } },
              { fullName: { contains: params.q, mode: 'insensitive' as const } },
            ],
          }
        : {}),
    };
    const [items, total] = await Promise.all([
      this.prisma.user.findMany({
        where,
        skip: params.skip,
        take: params.take,
        orderBy: { createdAt: 'desc' },
        include: { roles: { include: { role: true } } },
      }),
      this.prisma.user.count({ where }),
    ]);
    return { items: items.map((u) => this.toProfile(u)), total };
  }
}
