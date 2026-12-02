import { Prisma } from '@prisma/client';
import { prisma } from '../config/prisma';
import type { CreateProductInput } from '../schemas/product.schemas';
import type { ProductSort } from '../schemas/productQuery.schemas';

// Everything we load for the admin views and the detail page
export const productInclude = {
  category: { select: { id: true, name: true, slug: true } },
  inventory: { select: { quantity: true } },
} satisfies Prisma.ProductInclude;

export type ProductWithRelations = Prisma.ProductGetPayload<{
  include: typeof productInclude;
}>;

// A lighter shape for lists: no description, no internal fields
export const productListSelect = {
  id: true,
  name: true,
  slug: true,
  pricePaise: true,
  imageUrl: true,
  category: { select: { id: true, name: true, slug: true } },
  inventory: { select: { quantity: true } },
} satisfies Prisma.ProductSelect;

export type ProductListRow = Prisma.ProductGetPayload<{
  select: typeof productListSelect;
}>;

export type ProductListFilters = {
  categorySlug?: string;
  minPrice?: number;
  maxPrice?: number;
  inStock?: boolean;
  search?: string;
};

// The client can only pick one of these fixed orders. "id" breaks ties,
// so products with equal prices never jump between pages.
const ORDER_BY: Record<ProductSort, Prisma.ProductOrderByWithRelationInput[]> =
  {
    newest: [{ createdAt: 'desc' }, { id: 'asc' }],
    price_asc: [{ pricePaise: 'asc' }, { id: 'asc' }],
    price_desc: [{ pricePaise: 'desc' }, { id: 'asc' }],
    name_asc: [{ name: 'asc' }, { id: 'asc' }],
  };

function buildWhere(filters: ProductListFilters): Prisma.ProductWhereInput {
  // The public shop only ever shows active products
  const where: Prisma.ProductWhereInput = { isActive: true };

  if (filters.categorySlug) {
    where.category = { slug: filters.categorySlug };
  }

  if (filters.minPrice !== undefined || filters.maxPrice !== undefined) {
    where.pricePaise = {
      ...(filters.minPrice !== undefined ? { gte: filters.minPrice } : {}),
      ...(filters.maxPrice !== undefined ? { lte: filters.maxPrice } : {}),
    };
  }

  if (filters.inStock === true) {
    where.inventory = { is: { quantity: { gt: 0 } } };
  }

  if (filters.search) {
    where.OR = [
      { name: { contains: filters.search, mode: 'insensitive' } },
      { description: { contains: filters.search, mode: 'insensitive' } },
    ];
  }

  return where;
}

export const productRepository = {
  findById(id: string) {
    return prisma.product.findUnique({
      where: { id },
      include: productInclude,
    });
  },

  // Used by the public detail page: inactive products do not exist for customers
  findActiveBySlug(slug: string) {
    return prisma.product.findFirst({
      where: { slug, isActive: true },
      include: productInclude,
    });
  },

  // Returns [products on this page, total number of matching products]
  list(params: {
    filters: ProductListFilters;
    sort: ProductSort;
    page: number;
    limit: number;
  }) {
    const where = buildWhere(params.filters);

    return prisma.$transaction([
      prisma.product.findMany({
        where,
        select: productListSelect,
        orderBy: ORDER_BY[params.sort],
        skip: (params.page - 1) * params.limit,
        take: params.limit,
      }),
      prisma.product.count({ where }),
    ]);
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
