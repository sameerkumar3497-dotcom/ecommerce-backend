import { prisma } from '../config/prisma';

export const categoryRepository = {
  findAll() {
    return prisma.category.findMany({ orderBy: { name: 'asc' } });
  },

  create(data: { name: string; slug: string; description?: string }) {
    return prisma.category.create({ data });
  },

  update(
    id: string,
    data: { name?: string; slug?: string; description?: string | null },
  ) {
    return prisma.category.update({ where: { id }, data });
  },

  delete(id: string) {
    return prisma.category.delete({ where: { id } });
  },
};
