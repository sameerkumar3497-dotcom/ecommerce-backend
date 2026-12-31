import { NextFunction, Request, Response } from 'express';
import type { VerifyPaymentInput } from '../schemas/payment.schemas';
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

  async verify(req: Request, res: Response, next: NextFunction) {
    try {
      if (!req.user) {
        throw new UnauthorizedError();
      }
      const input: VerifyPaymentInput = req.body;
      const result = await paymentService.verifyPayment(req.user.id, input);
      res.status(200).json(result);
    } catch (err) {
      next(err);
    }
  },
};
