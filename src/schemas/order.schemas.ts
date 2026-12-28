import { z } from 'zod';

const text = (label: string, max: number) =>
  z
    .string({ error: `${label} is required` })
    .trim()
    .min(1, { error: `${label} is required` })
    .max(max, { error: `${label} must be at most ${max} characters` });

export const shippingSchema = z.object({
  name: text('Name', 100),
  phone: z
    .string({ error: 'Phone is required' })
    .trim()
    .regex(/^[6-9]\d{9}$/, {
      error: 'Phone must be a 10-digit Indian mobile number',
    }),
  line1: text('Address line 1', 150),
  // An empty value counts as "not provided"
  line2: z
    .string({ error: 'Address line 2 must be text' })
    .trim()
    .max(150, { error: 'Address line 2 must be at most 150 characters' })
    .transform((value) => (value === '' ? undefined : value))
    .optional(),
  city: text('City', 80),
  state: text('State', 80),
  postalCode: z
    .string({ error: 'Postal code is required' })
    .trim()
    .regex(/^[1-9]\d{5}$/, { error: 'Postal code must be a 6-digit PIN code' }),
});

export const createOrderSchema = z.object({
  shipping: shippingSchema,
});

// Admins can only ship and deliver. PAID comes from a real payment (Week 7),
// and CANCELLED has its own endpoint.
export const updateOrderStatusSchema = z.object({
  status: z.enum(['SHIPPED', 'DELIVERED'], {
    error: 'status must be SHIPPED or DELIVERED',
  }),
});

export type CreateOrderInput = z.infer<typeof createOrderSchema>;
export type UpdateOrderStatusInput = z.infer<typeof updateOrderStatusSchema>;
