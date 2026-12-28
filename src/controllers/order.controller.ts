import { NextFunction, Request, Response } from 'express';
import type {
  CreateOrderInput,
  UpdateOrderStatusInput,
} from '../schemas/order.schemas';
import type {
  ListAdminOrdersQuery,
  ListMyOrdersQuery,
} from '../schemas/orderQuery.schemas';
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

  async listMine(req: Request, res: Response, next: NextFunction) {
    try {
      if (!req.user) {
        throw new UnauthorizedError();
      }
      const query = res.locals.query as ListMyOrdersQuery;
      res.status(200).json(await orderService.listMine(req.user.id, query));
    } catch (err) {
      next(err);
    }
  },

  async getMine(req: Request, res: Response, next: NextFunction) {
    try {
      if (!req.user) {
        throw new UnauthorizedError();
      }
      const { id } = req.params as { id: string };
      const order = await orderService.getMine(req.user.id, id);
      res.status(200).json({ order });
    } catch (err) {
      next(err);
    }
  },

  async adminList(_req: Request, res: Response, next: NextFunction) {
    try {
      const query = res.locals.query as ListAdminOrdersQuery;
      res.status(200).json(await orderService.adminList(query));
    } catch (err) {
      next(err);
    }
  },

  async adminGet(req: Request, res: Response, next: NextFunction) {
    try {
      const { id } = req.params as { id: string };
      const order = await orderService.adminGet(id);
      res.status(200).json({ order });
    } catch (err) {
      next(err);
    }
  },

  async cancelMine(req: Request, res: Response, next: NextFunction) {
    try {
      if (!req.user) {
        throw new UnauthorizedError();
      }
      const { id } = req.params as { id: string };
      const order = await orderService.cancelMine(req.user.id, id);
      res.status(200).json({ order });
    } catch (err) {
      next(err);
    }
  },

  async adminUpdateStatus(req: Request, res: Response, next: NextFunction) {
    try {
      const { id } = req.params as { id: string };
      const { status }: UpdateOrderStatusInput = req.body;
      const order = await orderService.adminUpdateStatus(id, status);
      res.status(200).json({ order });
    } catch (err) {
      next(err);
    }
  },
};
