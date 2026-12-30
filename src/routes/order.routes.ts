import { Router } from 'express';
import { orderController } from '../controllers/order.controller';
import { authenticate } from '../middlewares/auth.middleware';
import { readIdempotencyKey } from '../middlewares/idempotency.middleware';
import {
  validate,
  validateParams,
  validateQuery,
} from '../middlewares/validate.middleware';
import { idParamSchema } from '../schemas/common.schemas';
import { createOrderSchema } from '../schemas/order.schemas';
import { listMyOrdersQuerySchema } from '../schemas/orderQuery.schemas';
import { paymentController } from '../controllers/payment.controller';

const router = Router();

// Every order route needs a logged-in user
router.use(authenticate);

// Orders are private: no browser, proxy or CDN may keep a copy
router.use((_req, res, next) => {
  res.set('Cache-Control', 'private, no-store');
  next();
});

router.post(
  '/',
  readIdempotencyKey,
  validate(createOrderSchema),
  orderController.create,
);
router.get(
  '/',
  validateQuery(listMyOrdersQuerySchema),
  orderController.listMine,
);
router.get('/:id', validateParams(idParamSchema), orderController.getMine);
router.post(
  '/:id/cancel',
  validateParams(idParamSchema),
  orderController.cancelMine,
);
router.post(
  '/:id/pay',
  validateParams(idParamSchema),
  paymentController.create,
);

export default router;
