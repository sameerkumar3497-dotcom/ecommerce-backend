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

export type AddCartItemInput = z.infer<typeof addCartItemSchema>;
