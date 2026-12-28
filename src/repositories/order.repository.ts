import { Prisma } from '@prisma/client';
import type { OrderStatus } from '@prisma/client';
import { prisma } from '../config/prisma';

// Checkout and cancel functions take the transaction client "tx", so all of them
// run inside the SAME transaction.
type Tx = Prisma.TransactionClient;

export const orderInclude = {
  items: { orderBy: [{ productName: 'asc' }, { id: 'asc' }] },
} satisfies Prisma.OrderInclude;

export type OrderWithItems = Prisma.OrderGetPayload<{
  include: typeof orderInclude;
}>;

// ----- Shapes for reading -----

// A list needs only a few fields (and the quantities, to count the units)
const orderListSelect = {
  id: true,
  orderNumber: true,
  status: true,
  totalPaise: true,
  createdAt: true,
  expiresAt: true,
  items: { select: { quantity: true } },
} satisfies Prisma.OrderSelect;

const customerSelect = {
  id: true,
  name: true,
  email: true,
} satisfies Prisma.UserSelect;

const adminOrderListSelect = {
  ...orderListSelect,
  user: { select: customerSelect },
} satisfies Prisma.OrderSelect;

const adminOrderInclude = {
  ...orderInclude,
  user: { select: customerSelect },
} satisfies Prisma.OrderInclude;

export type OrderListRow = Prisma.OrderGetPayload<{
  select: typeof orderListSelect;
}>;
export type AdminOrderListRow = Prisma.OrderGetPayload<{
  select: typeof adminOrderListSelect;
}>;
export type AdminOrderWithItems = Prisma.OrderGetPayload<{
  include: typeof adminOrderInclude;
}>;

// Newest first. "id" breaks ties so pages never repeat or skip orders
const newestFirst: Prisma.OrderOrderByWithRelationInput[] = [
  { createdAt: 'desc' },
  { id: 'asc' },
];

type ListParams = {
  page: number;
  limit: number;
  status?: OrderStatus | undefined;
  orderNumber?: number | undefined;
};

export const orderRepository = {
  // ===== Checkout (runs inside a transaction) =====

  // Locks the user's cart row. A second checkout of the same cart must wait for us.
  async lockCart(tx: Tx, userId: string) {
    const rows = await tx.$queryRaw<{ id: string }[]>`
      SELECT id FROM carts WHERE user_id = ${userId} FOR UPDATE`;
    return rows[0] ?? null;
  },

  findCartItems(tx: Tx, cartId: string) {
    return tx.cartItem.findMany({
      where: { cartId },
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
      select: {
        productId: true,
        quantity: true,
        product: { select: { name: true, pricePaise: true, isActive: true } },
      },
    });
  },

  // Locks the stock rows of the given products, ALWAYS in the same order (by product_id),
  // so two checkouts can never wait for each other in a circle (a deadlock).
  // The numbers returned are the up-to-date ones: if another transaction held a lock,
  // we waited for it and now see its result.
  lockStock(tx: Tx, productIds: string[]) {
    return tx.$queryRaw<{ product_id: string; quantity: number }[]>`
      SELECT product_id, quantity
      FROM inventory
      WHERE product_id IN (${Prisma.join(productIds)})
      ORDER BY product_id
      FOR UPDATE`;
  },

  // Finds the order that was created with this key (if any)
  findByKey(tx: Tx, userId: string, idempotencyKey: string) {
    return tx.order.findFirst({
      where: { userId, idempotencyKey },
      include: orderInclude,
    });
  },

  // The rows are already locked by us, so a plain decrement is safe
  decrementStock(tx: Tx, productId: string, quantity: number) {
    return tx.inventory.update({
      where: { productId },
      data: { quantity: { decrement: quantity } },
    });
  },

  createOrder(tx: Tx, data: Prisma.OrderUncheckedCreateInput) {
    return tx.order.create({ data, include: orderInclude });
  },

  async clearCart(tx: Tx, cartId: string) {
    await tx.cartItem.deleteMany({ where: { cartId } });
    await tx.cart.update({
      where: { id: cartId },
      data: { updatedAt: new Date() },
    });
  },

  // ===== Cancelling and status changes =====

  // Locks one order row, so two cancellations of the same order run one after the other.
  // With a userId, someone else's order simply does not exist for us.
  async lockOrder(tx: Tx, id: string, userId?: string) {
    const ownerFilter = userId
      ? Prisma.sql`AND user_id = ${userId}`
      : Prisma.empty;
    const rows = await tx.$queryRaw<{ id: string; status: OrderStatus }[]>`
      SELECT id, status FROM orders WHERE id = ${id} ${ownerFilter} FOR UPDATE`;
    return rows[0] ?? null;
  },

  findWithItems(tx: Tx, id: string) {
    return tx.order.findUniqueOrThrow({ where: { id }, include: orderInclude });
  },

  findOrderItems(tx: Tx, orderId: string) {
    return tx.orderItem.findMany({
      where: { orderId },
      orderBy: { productId: 'asc' },
      select: { productId: true, quantity: true },
    });
  },

  // The stock rows are already locked by us, so a plain increment is safe
  incrementStock(tx: Tx, productId: string, quantity: number) {
    return tx.inventory.update({
      where: { productId },
      data: { quantity: { increment: quantity } },
    });
  },

  cancel(tx: Tx, id: string) {
    return tx.order.update({
      where: { id },
      data: { status: 'CANCELLED', cancelledAt: new Date() },
      include: orderInclude,
    });
  },

  // Compare-and-set: changes the order only if it is still in one of the expected states.
  // Returns true if THIS call made the change.
  async transition(
    id: string,
    from: OrderStatus[],
    data: Prisma.OrderUncheckedUpdateManyInput,
  ): Promise<boolean> {
    const { count } = await prisma.order.updateMany({
      where: { id, status: { in: from } },
      data,
    });
    return count === 1;
  },

  findStatus(id: string) {
    return prisma.order.findUnique({ where: { id }, select: { status: true } });
  },

  // ===== Customer reads =====

  // Returns [orders on this page, total number of matching orders]
  listForUser(userId: string, { page, limit, status }: ListParams) {
    // The user id is part of the filter: a customer can only ever see their own orders
    const where: Prisma.OrderWhereInput = {
      userId,
      ...(status ? { status } : {}),
    };

    return prisma.$transaction([
      prisma.order.findMany({
        where,
        select: orderListSelect,
        orderBy: newestFirst,
        skip: (page - 1) * limit,
        take: limit,
      }),
      prisma.order.count({ where }),
    ]);
  },

  // Ownership is part of the QUERY, so someone else's order simply "does not exist"
  findForUser(userId: string, id: string) {
    return prisma.order.findFirst({
      where: { id, userId },
      include: orderInclude,
    });
  },

  // ===== Admin reads =====

  adminList({ page, limit, status, orderNumber }: ListParams) {
    const where: Prisma.OrderWhereInput = {
      ...(status ? { status } : {}),
      ...(orderNumber !== undefined ? { orderNumber } : {}),
    };

    return prisma.$transaction([
      prisma.order.findMany({
        where,
        select: adminOrderListSelect,
        orderBy: newestFirst,
        skip: (page - 1) * limit,
        take: limit,
      }),
      prisma.order.count({ where }),
    ]);
  },

  adminFindById(id: string) {
    return prisma.order.findUnique({
      where: { id },
      include: adminOrderInclude,
    });
  },
};
