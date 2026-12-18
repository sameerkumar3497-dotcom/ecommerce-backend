import { Prisma } from '@prisma/client';
import { prisma } from '../config/prisma';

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
};
