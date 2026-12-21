import { Prisma } from '@prisma/client';
import { prisma } from '../config/prisma';
import { isPrismaError } from '../utils/prismaErrors';

// Everything the cart view needs, loaded together
const cartSelect = {
  items: {
    orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
    select: {
      quantity: true,
      product: {
        select: {
          id: true,
          name: true,
          slug: true,
          imageUrl: true,
          pricePaise: true,
          isActive: true,
          inventory: { select: { quantity: true } },
        },
      },
    },
  },
} satisfies Prisma.CartSelect;

export type CartWithItems = Prisma.CartGetPayload<{
  select: typeof cartSelect;
}>;

export const cartRepository = {
  // Returns null when the user has no cart yet (we never create one on a read)
  findByUserId(userId: string) {
    return prisma.cart.findUnique({ where: { userId }, select: cartSelect });
  },

  // Just the cart's id, or null. Used by operations that must not create a cart
  findCartId(userId: string) {
    return prisma.cart.findUnique({ where: { userId }, select: { id: true } });
  },

  // Inactive products do not exist for customers
  findPurchasableProduct(productId: string) {
    return prisma.product.findFirst({
      where: { id: productId, isActive: true },
      select: { id: true, inventory: { select: { quantity: true } } },
    });
  },

  // Finds the user's cart, or creates it on the first add
  async getOrCreate(userId: string) {
    try {
      return await prisma.cart.upsert({
        where: { userId },
        create: { userId },
        update: {},
        select: { id: true },
      });
    } catch (err) {
      if (isPrismaError(err, 'P2002')) {
        // Two first adds at the same moment: the other request created it
        return prisma.cart.findUniqueOrThrow({
          where: { userId },
          select: { id: true },
        });
      }
      throw err;
    }
  },

  findItem(cartId: string, productId: string) {
    return prisma.cartItem.findUnique({
      where: { cartId_productId: { cartId, productId } },
      select: { quantity: true },
    });
  },

  countLines(cartId: string) {
    return prisma.cartItem.count({ where: { cartId } });
  },

  // Adds to an existing line, but only if the new total stays within the limit.
  // This is ONE atomic UPDATE, so two simultaneous requests cannot both pass the limit.
  async incrementIfWithinLimit(
    cartId: string,
    productId: string,
    quantity: number,
    limit: number,
  ): Promise<boolean> {
    const { count } = await prisma.cartItem.updateMany({
      where: { cartId, productId, quantity: { lte: limit - quantity } },
      data: { quantity: { increment: quantity } },
    });
    return count === 1;
  },

  // Sets an exact quantity. Returns false if the line no longer exists
  async setItemQuantity(
    cartId: string,
    productId: string,
    quantity: number,
  ): Promise<boolean> {
    const { count } = await prisma.cartItem.updateMany({
      where: { cartId, productId },
      data: { quantity },
    });
    return count === 1;
  },

  createItem(cartId: string, productId: string, quantity: number) {
    return prisma.cartItem.create({ data: { cartId, productId, quantity } });
  },

  // Does nothing (and does not fail) if the line is not there
  deleteItem(cartId: string, productId: string) {
    return prisma.cartItem.deleteMany({ where: { cartId, productId } });
  },

  deleteAllItems(cartId: string) {
    return prisma.cartItem.deleteMany({ where: { cartId } });
  },

  // Active products among the given ids, with their stock.
  // Inactive and unknown ids are simply missing from the result
  findPurchasableProducts(ids: string[]) {
    return prisma.product.findMany({
      where: { id: { in: ids }, isActive: true },
      select: { id: true, inventory: { select: { quantity: true } } },
    });
  },

  findItems(cartId: string) {
    return prisma.cartItem.findMany({
      where: { cartId },
      select: { productId: true },
    });
  },

  // INSERT ... ON CONFLICT DO NOTHING: returns true only if THIS call created the line
  async createItemIfAbsent(
    cartId: string,
    productId: string,
    quantity: number,
  ): Promise<boolean> {
    const { count } = await prisma.cartItem.createMany({
      data: [{ cartId, productId, quantity }],
      skipDuplicates: true,
    });
    return count === 1;
  },

  // Raises a quantity to at least `quantity`. It never lowers one. One atomic UPDATE
  async raiseItemQuantity(
    cartId: string,
    productId: string,
    quantity: number,
  ): Promise<void> {
    await prisma.cartItem.updateMany({
      where: { cartId, productId, quantity: { lt: quantity } },
      data: { quantity },
    });
  },

  // Records the last activity on the cart
  touch(cartId: string) {
    return prisma.cart.update({
      where: { id: cartId },
      data: { updatedAt: new Date() },
    });
  },
};
