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
      const idempotencyKey = res.locals.idempotencyKey as string | undefined;

      const { order, replayed } = await orderService.checkout(
        req.user.id,
        input,
        idempotencyKey,
      );

      if (replayed) {
        // The same request was already handled: return that order, not a new one
        res.set('Idempotent-Replayed', 'true');
        res.status(200).json({ order });
        return;
      }
      res.status(201).json({ order });
    } catch (err) {
      next(err);
    }
  },
};
