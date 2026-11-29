import { Router } from 'express';
import { categoryController } from '../controllers/category.controller';
import { authenticate } from '../middlewares/auth.middleware';
import { authorize } from '../middlewares/authorize.middleware';
import { validate, validateParams } from '../middlewares/validate.middleware';
import {
  createCategorySchema,
  updateCategorySchema,
} from '../schemas/category.schemas';
import { idParamSchema } from '../schemas/common.schemas';

const router = Router();

// Every route in this file needs a logged-in ADMIN
router.use(authenticate, authorize('ADMIN'));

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

export default router;
