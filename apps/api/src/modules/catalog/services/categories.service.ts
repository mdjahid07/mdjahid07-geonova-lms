import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../../database/prisma.service';

@Injectable()
export class CategoriesService {
  constructor(private readonly prisma: PrismaService) {}

  /** Returns the category tree (roots with nested children). */
  async tree() {
    const all = await this.prisma.category.findMany({
      where: { isActive: true },
      orderBy: { sortOrder: 'asc' },
    });
    const byParent = new Map<string | null, any[]>();
    for (const c of all) {
      const key = c.parentId ?? null;
      if (!byParent.has(key)) byParent.set(key, []);
      byParent.get(key)!.push({ ...c, children: [] });
    }
    const attach = (node: any) => {
      node.children = byParent.get(node.id) ?? [];
      node.children.forEach(attach);
      return node;
    };
    return (byParent.get(null) ?? []).map(attach);
  }
}
