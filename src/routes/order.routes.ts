import { Router } from 'express';
import { orderController } from '../controllers/order.controller';
import { authenticate } from '../middlewares/auth.middleware';
import { readIdempotencyKey } from '../middlewares/idempotency.middleware';
import { validate } from '../middlewares/validate.middleware';
import { createOrderSchema } from '../schemas/order.schemas';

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

export default router;
