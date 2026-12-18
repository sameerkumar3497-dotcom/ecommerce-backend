import { Router } from 'express';
import { cartController } from '../controllers/cart.controller';
import { authenticate } from '../middlewares/auth.middleware';

const router = Router();

// Every cart route needs a logged-in user
router.use(authenticate);

// Cart data is private: no browser, proxy or CDN may keep a copy
router.use((_req, res, next) => {
  res.set('Cache-Control', 'private, no-store');
  next();
});

router.get('/', cartController.get);

export default router;
