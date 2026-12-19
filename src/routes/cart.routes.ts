import { Router } from 'express';
import { cartController } from '../controllers/cart.controller';
import { authenticate } from '../middlewares/auth.middleware';
import { validate, validateParams } from '../middlewares/validate.middleware';
import {
  addCartItemSchema,
  cartItemParamSchema,
  updateCartItemSchema,
} from '../schemas/cart.schemas';

const router = Router();

// Every cart route needs a logged-in user
router.use(authenticate);

// Cart data is private: no browser, proxy or CDN may keep a copy
router.use((_req, res, next) => {
  res.set('Cache-Control', 'private, no-store');
  next();
});

router.get('/', cartController.get);
router.delete('/', cartController.clear);

router.post('/items', validate(addCartItemSchema), cartController.addItem);
router.patch(
  '/items/:productId',
  validateParams(cartItemParamSchema),
  validate(updateCartItemSchema),
  cartController.setItemQuantity,
);
router.delete(
  '/items/:productId',
  validateParams(cartItemParamSchema),
  cartController.removeItem,
);

export default router;
