import { randomBytes } from 'node:crypto';
import {
  toProductResponse,
  toPublicDetail,
  toPublicListItem,
} from '../mappers/product.mapper';
import { productRepository } from '../repositories/product.repository';
import type {
  CreateProductInput,
  UpdateProductInput,
  UpdateStockInput,
} from '../schemas/product.schemas';
import type { ListProductsQuery } from '../schemas/productQuery.schemas';
import {
  ConflictError,
  NotFoundError,
  ValidationError,
} from '../utils/AppError';
import { omitUndefined } from '../utils/omitUndefined';
import { isPrismaError } from '../utils/prismaErrors';
import { slugify } from '../utils/slug';

const MAX_SLUG_ATTEMPTS = 4;

const categoryNotFound = () =>
  new ValidationError([{ field: 'categoryId', message: 'Category not found' }]);

export const productService = {
  // ---------- Public ----------
  async list(query: ListProductsQuery) {
    const { page, limit, sort, category, minPrice, maxPrice, inStock, search } =
      query;

    const filters = omitUndefined({
      categorySlug: category,
      minPrice,
      maxPrice,
      inStock,
      search,
    });

    const [items, total] = await productRepository.list({
      filters,
      sort,
      page,
      limit,
    });
    const totalPages = Math.ceil(total / limit);

    return {
      products: items.map(toPublicListItem),
      pagination: {
        page,
        limit,
        total,
        totalPages,
        hasNext: page < totalPages,
        hasPrev: page > 1,
      },
    };
  },

  async getBySlug(slug: string) {
    const product = await productRepository.findActiveBySlug(slug);
    if (!product) {
      throw new NotFoundError('Product not found');
    }
    return toPublicDetail(product);
  },

  // ---------- Admin ----------
  async create(input: CreateProductInput) {
    const baseSlug = slugify(input.name);

    for (let attempt = 0; attempt < MAX_SLUG_ATTEMPTS; attempt++) {
      const slug =
        attempt === 0
          ? baseSlug
          : `${baseSlug}-${randomBytes(2).toString('hex')}`;

      try {
        const product = await productRepository.create({ ...input, slug });
        return toProductResponse(product);
      } catch (err) {
        if (isPrismaError(err, 'P2002')) continue; // slug already taken: try another
        if (isPrismaError(err, 'P2003')) throw categoryNotFound();
        throw err;
      }
    }

    throw new ConflictError(
      'Could not generate a unique slug, please try again',
    );
  },

  async getById(id: string) {
    const product = await productRepository.findById(id);
    if (!product) {
      throw new NotFoundError('Product not found');
    }
    return toProductResponse(product);
  },

  async update(id: string, input: UpdateProductInput) {
    try {
      const product = await productRepository.update(id, omitUndefined(input));
      return toProductResponse(product);
    } catch (err) {
      if (isPrismaError(err, 'P2025'))
        throw new NotFoundError('Product not found');
      if (isPrismaError(err, 'P2003')) throw categoryNotFound();
      throw err;
    }
  },

  async setStock(id: string, { quantity }: UpdateStockInput) {
    try {
      const product = await productRepository.setStock(id, quantity);
      return toProductResponse(product);
    } catch (err) {
      if (isPrismaError(err, 'P2025'))
        throw new NotFoundError('Product not found');
      throw err;
    }
  },

  // Soft delete: the product stays in the database but disappears from the shop
  async deactivate(id: string) {
    try {
      await productRepository.update(id, { isActive: false });
    } catch (err) {
      if (isPrismaError(err, 'P2025'))
        throw new NotFoundError('Product not found');
      throw err;
    }
  },
};
