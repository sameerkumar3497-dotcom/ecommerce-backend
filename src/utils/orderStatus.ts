import type { OrderStatus } from '@prisma/client';

// Which status may follow which. "Record<OrderStatus, ...>" makes TypeScript complain
// if a new status is added to the database but forgotten here.
export const TRANSITIONS: Record<OrderStatus, readonly OrderStatus[]> = {
  PENDING: ['PAID', 'CANCELLED'],
  PAID: ['SHIPPED', 'CANCELLED'],
  SHIPPED: ['DELIVERED'],
  DELIVERED: [],
  CANCELLED: [],
};

// Customers can only cancel orders that are not paid yet.
// Cancelling a PAID order needs a refund, which arrives in Week 7.
export const CANCELLABLE_BY_CUSTOMER: readonly OrderStatus[] = ['PENDING'];

export function canTransition(from: OrderStatus, to: OrderStatus): boolean {
  return TRANSITIONS[from].includes(to);
}

// The statuses an order may be in right before moving to "to"
export function sourcesOf(to: OrderStatus): OrderStatus[] {
  return (Object.keys(TRANSITIONS) as OrderStatus[]).filter((from) =>
    canTransition(from, to),
  );
}
