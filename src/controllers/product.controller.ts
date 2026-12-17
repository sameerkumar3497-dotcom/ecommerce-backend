import { NextFunction, Request, Response } from 'express';
import type {
  CreateProductInput,
  UpdateProductInput,
  UpdateStockInput,
} from '../schemas/product.schemas';
import { productService } from '../services/product.service';
import type { ListProductsQuery } from '../schemas/productQuery.schemas';
import { BadRequestError } from '../utils/AppError';

export const productController = {
  async list(_req: Request, res: Response, next: NextFunction) {
    try {
      const query = res.locals.query as ListProductsQuery;
      const result = await productService.list(query);
      res.status(200).json(result);
    } catch (err) {
      next(err);
    }
  },

  async getBySlug(req: Request, res: Response, next: NextFunction) {
    try {
      const { slug } = req.params as { slug: string };
      const product = await productService.getBySlug(slug);
      res.status(200).json({ product });
    } catch (err) {
      next(err);
    }
  },

  async create(req: Request, res: Response, next: NextFunction) {
    try {
      const input: CreateProductInput = req.body;
      const product = await productService.create(input);
      res.status(201).json({ product });
    } catch (err) {
      next(err);
    }
  },

  async getById(req: Request, res: Response, next: NextFunction) {
    try {
      const { id } = req.params as { id: string };
      const product = await productService.getById(id);
      res.status(200).json({ product });
    } catch (err) {
      next(err);
    }
  },

  async update(req: Request, res: Response, next: NextFunction) {
    try {
      const { id } = req.params as { id: string };
      const input: UpdateProductInput = req.body;
      const product = await productService.update(id, input);
      res.status(200).json({ product });
    } catch (err) {
      next(err);
    }
  },

  async setStock(req: Request, res: Response, next: NextFunction) {
    try {
      const { id } = req.params as { id: string };
      const input: UpdateStockInput = req.body;
      const product = await productService.setStock(id, input);
      res.status(200).json({ product });
    } catch (err) {
      next(err);
    }
  },

  async remove(req: Request, res: Response, next: NextFunction) {
    try {
      const { id } = req.params as { id: string };
      await productService.deactivate(id);
      res.status(204).send();
    } catch (err) {
      next(err);
    }
  },

  async setImage(req: Request, res: Response, next: NextFunction) {
    try {
      const { id } = req.params as { id: string };
      if (!req.file) {
        throw new BadRequestError(
          'Image file is required (form field "image")',
        );
      }
      const product = await productService.setImage(id, req.file.buffer);
      res.status(200).json({ product });
    } catch (err) {
      next(err);
    }
  },

  async removeImage(req: Request, res: Response, next: NextFunction) {
    try {
      const { id } = req.params as { id: string };
      await productService.removeImage(id);
      res.status(204).send();
    } catch (err) {
      next(err);
    }
  },
};
