import { z } from 'zod';
import { MAX_QUANTITY_PER_ITEM } from '../config/limits';

export const addCartItemSchema = z.object({
  productId: z.uuid({ error: 'Invalid product id' }),
  quantity: z
    .int({ error: 'Quantity must be a whole number' })
    .min(1, { error: 'Quantity must be at least 1' })
    .max(MAX_QUANTITY_PER_ITEM, {
      error: `Quantity must be at most ${MAX_QUANTITY_PER_ITEM}`,
    })
    .default(1),
});

export const cartItemParamSchema = z.object({
  productId: z.uuid({ error: 'Invalid product id' }),
});

export const updateCartItemSchema = z.object({
  quantity: z
    .int({ error: 'Quantity must be a whole number' })
    .min(1, {
      error: 'Quantity must be at least 1 (use DELETE to remove an item)',
    })
    .max(MAX_QUANTITY_PER_ITEM, {
      error: `Quantity must be at most ${MAX_QUANTITY_PER_ITEM}`,
    }),
});

export const mergeCartSchema = z.object({
  items: z
    .array(
      z.object({
        productId: z.uuid({ error: 'Invalid product id' }),
        // Lenient on purpose: the server caps the quantity and reports when it did
        quantity: z
          .int({ error: 'Quantity must be a whole number' })
          .min(1, { error: 'Quantity must be at least 1' })
          .max(1000, { error: 'Quantity must be at most 1000' }),
      }),
      { error: 'items must be a list' },
    )
    .max(100, { error: 'You can merge at most 100 items at once' }),
});

export type AddCartItemInput = z.infer<typeof addCartItemSchema>;
export type UpdateCartItemInput = z.infer<typeof updateCartItemSchema>;
export type MergeCartInput = z.infer<typeof mergeCartSchema>;
