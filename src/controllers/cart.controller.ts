import { NextFunction, Request, Response } from 'express';
import { cartService } from '../services/cart.service';
import type {
  AddCartItemInput,
  UpdateCartItemInput,
} from '../schemas/cart.schemas';
import { UnauthorizedError } from '../utils/AppError';

export const cartController = {
  async get(req: Request, res: Response, next: NextFunction) {
    try {
      if (!req.user) {
        throw new UnauthorizedError();
      }
      const cart = await cartService.getCart(req.user.id);
      res.status(200).json({ cart });
    } catch (err) {
      next(err);
    }
  },

  async addItem(req: Request, res: Response, next: NextFunction) {
    try {
      if (!req.user) {
        throw new UnauthorizedError();
      }
      const input: AddCartItemInput = req.body;
      const cart = await cartService.addItem(req.user.id, input);
      res.status(200).json({ cart });
    } catch (err) {
      next(err);
    }
  },

  async setItemQuantity(req: Request, res: Response, next: NextFunction) {
    try {
      if (!req.user) {
        throw new UnauthorizedError();
      }
      const { productId } = req.params as { productId: string };
      const { quantity }: UpdateCartItemInput = req.body;
      const cart = await cartService.setItemQuantity(
        req.user.id,
        productId,
        quantity,
      );
      res.status(200).json({ cart });
    } catch (err) {
      next(err);
    }
  },

  async removeItem(req: Request, res: Response, next: NextFunction) {
    try {
      if (!req.user) {
        throw new UnauthorizedError();
      }
      const { productId } = req.params as { productId: string };
      const cart = await cartService.removeItem(req.user.id, productId);
      res.status(200).json({ cart });
    } catch (err) {
      next(err);
    }
  },

  async clear(req: Request, res: Response, next: NextFunction) {
    try {
      if (!req.user) {
        throw new UnauthorizedError();
      }
      const cart = await cartService.clear(req.user.id);
      res.status(200).json({ cart });
    } catch (err) {
      next(err);
    }
  },
};
