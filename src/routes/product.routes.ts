import { Router } from 'express';
import { productController } from '../controllers/product.controller';
import {
  validateParams,
  validateQuery,
} from '../middlewares/validate.middleware';
import { slugParamSchema } from '../schemas/common.schemas';
import { listProductsQuerySchema } from '../schemas/productQuery.schemas';

const router = Router();

// Public: no login needed
router.get('/', validateQuery(listProductsQuerySchema), productController.list);
router.get(
  '/:slug',
  validateParams(slugParamSchema),
  productController.getBySlug,
);

export default router;
