import { NextFunction, Request, Response } from 'express';
import type { CreateOrderInput } from '../schemas/order.schemas';
import { orderService } from '../services/order.service';
import { UnauthorizedError } from '../utils/AppError';

export const orderController = {
  async create(req: Request, res: Response, next: NextFunction) {
    try {
      if (!req.user) {
        throw new UnauthorizedError();
      }
      const input: CreateOrderInput = req.body;
      const order = await orderService.checkout(req.user.id, input);
      res.status(201).json({ order });
    } catch (err) {
      next(err);
    }
  },
};
