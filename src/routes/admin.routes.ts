import { Router } from 'express';
import { categoryController } from '../controllers/category.controller';
import { orderController } from '../controllers/order.controller';
import { productController } from '../controllers/product.controller';
import { authenticate } from '../middlewares/auth.middleware';
import { authorize } from '../middlewares/authorize.middleware';
import { uploadImage } from '../middlewares/upload.middleware';
import {
  validate,
  validateParams,
  validateQuery,
} from '../middlewares/validate.middleware';
import {
  createCategorySchema,
  updateCategorySchema,
} from '../schemas/category.schemas';
import { idParamSchema } from '../schemas/common.schemas';
import { listAdminOrdersQuerySchema } from '../schemas/orderQuery.schemas';
import {
  createProductSchema,
  updateProductSchema,
  updateStockSchema,
} from '../schemas/product.schemas';
import { updateOrderStatusSchema } from '../schemas/order.schemas';

const router = Router();

// Every route in this file needs a logged-in ADMIN
router.use(authenticate, authorize('ADMIN'));

// Admin responses contain customer and business data: nothing may keep a copy
router.use((_req, res, next) => {
  res.set('Cache-Control', 'private, no-store');
  next();
});

router.get('/ping', (req, res) => {
  res.json({ message: 'Hello admin', userId: req.user?.id });
});

// Categories
router.post(
  '/categories',
  validate(createCategorySchema),
  categoryController.create,
);
router.patch(
  '/categories/:id',
  validateParams(idParamSchema),
  validate(updateCategorySchema),
  categoryController.update,
);
router.delete(
  '/categories/:id',
  validateParams(idParamSchema),
  categoryController.remove,
);

// Products
router.post(
  '/products',
  validate(createProductSchema),
  productController.create,
);
router.get(
  '/products/:id',
  validateParams(idParamSchema),
  productController.getById,
);
router.patch(
  '/products/:id',
  validateParams(idParamSchema),
  validate(updateProductSchema),
  productController.update,
);
router.patch(
  '/products/:id/stock',
  validateParams(idParamSchema),
  validate(updateStockSchema),
  productController.setStock,
);
router.delete(
  '/products/:id',
  validateParams(idParamSchema),
  productController.remove,
);
router.put(
  '/products/:id/image',
  validateParams(idParamSchema),
  uploadImage,
  productController.setImage,
);
router.delete(
  '/products/:id/image',
  validateParams(idParamSchema),
  productController.removeImage,
);

// Orders
router.get(
  '/orders',
  validateQuery(listAdminOrdersQuerySchema),
  orderController.adminList,
);
router.get(
  '/orders/:id',
  validateParams(idParamSchema),
  orderController.adminGet,
);
router.patch(
  '/orders/:id/status',
  validateParams(idParamSchema),
  validate(updateOrderStatusSchema),
  orderController.adminUpdateStatus,
);

export default router;
