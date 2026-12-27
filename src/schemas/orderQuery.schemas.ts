import type { OrderStatus } from '@prisma/client';
import { z } from 'zod';
import { intParam } from './common.schemas';

// "satisfies" makes TypeScript complain if this list ever drifts from the database enum
export const ORDER_STATUSES = [
  'PENDING',
  'PAID',
  'SHIPPED',
  'DELIVERED',
  'CANCELLED',
] as const satisfies readonly OrderStatus[];

const pageField = intParam('page')
  .min(1, { error: 'page must be at least 1' })
  .max(10_000, { error: 'page must be at most 10000' })
  .default(1);

const limitField = intParam('limit')
  .min(1, { error: 'limit must be at least 1' })
  .max(50, { error: 'limit must be at most 50' })
  .default(20);

const statusField = z
  .enum(ORDER_STATUSES, {
    error: `status must be one of: ${ORDER_STATUSES.join(', ')}`,
  })
  .optional();

export const listMyOrdersQuerySchema = z.object({
  page: pageField,
  limit: limitField,
  status: statusField,
});

export const listAdminOrdersQuerySchema = z.object({
  page: pageField,
  limit: limitField,
  status: statusField,
  orderNumber: intParam('orderNumber')
    .min(1, { error: 'orderNumber must be at least 1' })
    .max(2_147_483_647, { error: 'orderNumber is too large' })
    .optional(),
});

export type ListMyOrdersQuery = z.infer<typeof listMyOrdersQuerySchema>;
export type ListAdminOrdersQuery = z.infer<typeof listAdminOrdersQuerySchema>;
