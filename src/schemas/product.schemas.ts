import { z } from 'zod';
import { slugify } from '../utils/slug';

const MAX_PRICE_PAISE = 100_000_000; // Rs 10,00,000
const MAX_STOCK = 100_000;

const nameField = z
  .string({ error: 'Name is required' })
  .trim()
  .min(1, { error: 'Name is required' })
  .max(150, { error: 'Name must be at most 150 characters' })
  .refine((value) => slugify(value).length > 0, {
    error: 'Name must contain at least one English letter or number',
  });

const descriptionField = z
  .string({ error: 'Description is required' })
  .trim()
  .min(1, { error: 'Description is required' })
  .max(5000, { error: 'Description must be at most 5000 characters' });

const priceField = z
  .int({
    error:
      'Price must be a whole number of paise (for example 49900 for Rs 499)',
  })
  .min(1, { error: 'Price must be at least 1 paisa' })
  .max(MAX_PRICE_PAISE, {
    error: `Price must be at most ${MAX_PRICE_PAISE} paise`,
  });

const categoryIdField = z.uuid({ error: 'Invalid category id' });

const quantityField = z
  .int({ error: 'Stock must be a whole number' })
  .min(0, { error: 'Stock cannot be negative' })
  .max(MAX_STOCK, { error: `Stock must be at most ${MAX_STOCK}` });

export const createProductSchema = z.object({
  name: nameField,
  description: descriptionField,
  pricePaise: priceField,
  categoryId: categoryIdField,
  stock: quantityField.default(0),
});

export const updateProductSchema = z
  .object({
    name: nameField.optional(),
    description: descriptionField.optional(),
    pricePaise: priceField.optional(),
    categoryId: categoryIdField.optional(),
    isActive: z.boolean({ error: 'isActive must be true or false' }).optional(),
  })
  .refine((data) => Object.keys(data).length > 0, {
    error: 'Provide at least one field to update',
  });

export const updateStockSchema = z.object({
  quantity: quantityField,
});

export type CreateProductInput = z.infer<typeof createProductSchema>;
export type UpdateProductInput = z.infer<typeof updateProductSchema>;
export type UpdateStockInput = z.infer<typeof updateStockSchema>;
