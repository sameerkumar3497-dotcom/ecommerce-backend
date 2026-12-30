import { NextFunction, Request, Response } from 'express';
import { paymentService } from '../services/payment.service';
import { UnauthorizedError } from '../utils/AppError';

export const paymentController = {
  async create(req: Request, res: Response, next: NextFunction) {
    try {
      if (!req.user) {
        throw new UnauthorizedError();
      }
      const { id } = req.params as { id: string };
      const result = await paymentService.createPayment(req.user.id, id);
      res.status(201).json(result);
    } catch (err) {
      next(err);
    }
  },
};
