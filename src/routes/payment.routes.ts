import { Router } from 'express';
import { paymentController } from '../controllers/payment.controller';
import { authenticate } from '../middlewares/auth.middleware';
import { validate } from '../middlewares/validate.middleware';
import { verifyPaymentSchema } from '../schemas/payment.schemas';

const router = Router();

// Every payment route needs a logged-in user
router.use(authenticate);

// Payment data is private: no browser, proxy or CDN may keep a copy
router.use((_req, res, next) => {
  res.set('Cache-Control', 'private, no-store');
  next();
});

router.post('/verify', validate(verifyPaymentSchema), paymentController.verify);

export default router;
