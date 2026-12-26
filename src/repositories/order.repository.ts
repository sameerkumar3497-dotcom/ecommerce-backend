import { Prisma } from '@prisma/client';

// Every function here takes the transaction client "tx", so all of them
// run inside the SAME transaction.
type Tx = Prisma.TransactionClient;

export const orderInclude = {
  items: { orderBy: [{ productName: 'asc' }, { id: 'asc' }] },
} satisfies Prisma.OrderInclude;

export type OrderWithItems = Prisma.OrderGetPayload<{
  include: typeof orderInclude;
}>;

export const orderRepository = {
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
  // The numbers returned are the up-to-date ones: if another checkout held a lock,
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
};
