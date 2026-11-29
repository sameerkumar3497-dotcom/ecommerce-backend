import { NextFunction, Request, Response } from 'express';
import type {
  CreateCategoryInput,
  UpdateCategoryInput,
} from '../schemas/category.schemas';
import { categoryService } from '../services/category.service';

export const categoryController = {
  async list(_req: Request, res: Response, next: NextFunction) {
    try {
      const categories = await categoryService.list();
      res.status(200).json({ categories });
    } catch (err) {
      next(err);
    }
  },

  async create(req: Request, res: Response, next: NextFunction) {
    try {
      const input: CreateCategoryInput = req.body;
      const category = await categoryService.create(input);
      res.status(201).json({ category });
    } catch (err) {
      next(err);
    }
  },

  async update(req: Request, res: Response, next: NextFunction) {
    try {
      const { id } = req.params as { id: string };
      const input: UpdateCategoryInput = req.body;
      const category = await categoryService.update(id, input);
      res.status(200).json({ category });
    } catch (err) {
      next(err);
    }
  },

  async remove(req: Request, res: Response, next: NextFunction) {
    try {
      const { id } = req.params as { id: string };
      await categoryService.remove(id);
      res.status(204).send();
    } catch (err) {
      next(err);
    }
  },
};
