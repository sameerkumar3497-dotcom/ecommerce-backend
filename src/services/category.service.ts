import { categoryRepository } from '../repositories/category.repository';
import type {
  CreateCategoryInput,
  UpdateCategoryInput,
} from '../schemas/category.schemas';
import { ConflictError, NotFoundError } from '../utils/AppError';
import { isPrismaError } from '../utils/prismaErrors';
import { slugify } from '../utils/slug';

export const categoryService = {
  list() {
    return categoryRepository.findAll();
  },

  async create({ name, description }: CreateCategoryInput) {
    try {
      return await categoryRepository.create({
        name,
        slug: slugify(name),
        ...(description !== undefined ? { description } : {}),
      });
    } catch (err) {
      if (isPrismaError(err, 'P2002')) {
        throw new ConflictError('A category with this name already exists');
      }
      throw err;
    }
  },

  async update(id: string, { name, description }: UpdateCategoryInput) {
    try {
      return await categoryRepository.update(id, {
        ...(name !== undefined ? { name, slug: slugify(name) } : {}),
        ...(description !== undefined ? { description } : {}),
      });
    } catch (err) {
      if (isPrismaError(err, 'P2002')) {
        throw new ConflictError('A category with this name already exists');
      }
      if (isPrismaError(err, 'P2025')) {
        throw new NotFoundError('Category not found');
      }
      throw err;
    }
  },

  async remove(id: string) {
    try {
      await categoryRepository.delete(id);
    } catch (err) {
      if (isPrismaError(err, 'P2025')) {
        throw new NotFoundError('Category not found');
      }
      if (isPrismaError(err, 'P2003')) {
        throw new ConflictError(
          'Cannot delete a category that still has products',
        );
      }
      throw err;
    }
  },
};
