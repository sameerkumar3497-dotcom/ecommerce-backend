import { Prisma } from '@prisma/client';
import { prisma } from '../config/prisma';
import type { CreateProductInput } from '../schemas/product.schemas';

// What we load with every product
export const productInclude = {
  category: { select: { id: true, name: true, slug: true } },
  inventory: { select: { quantity: true } },
} satisfies Prisma.ProductInclude;

export type ProductWithRelations = Prisma.ProductGetPayload<{
  include: typeof productInclude;
}>;

export const productRepository = {
  findById(id: string) {
    return prisma.product.findUnique({
      where: { id },
      include: productInclude,
    });
  },

  // One nested write: the product and its inventory row are created together or not at all
  create(data: CreateProductInput & { slug: string }) {
    const { stock, ...product } = data;
    return prisma.product.create({
      data: { ...product, inventory: { create: { quantity: stock } } },
      include: productInclude,
    });
  },

  update(id: string, data: Prisma.ProductUncheckedUpdateInput) {
    return prisma.product.update({
      where: { id },
      data,
      include: productInclude,
    });
  },

  setStock(id: string, quantity: number) {
    return prisma.product.update({
      where: { id },
      data: { inventory: { update: { quantity } } },
      include: productInclude,
    });
  },
};
