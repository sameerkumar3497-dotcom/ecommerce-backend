import { MAX_CART_LINES, MAX_QUANTITY_PER_ITEM } from '../config/limits';
import { toCartResponse } from '../mappers/cart.mapper';
import { cartRepository } from '../repositories/cart.repository';
import type { AddCartItemInput } from '../schemas/cart.schemas';
import { ConflictError, NotFoundError } from '../utils/AppError';
import { isPrismaError } from '../utils/prismaErrors';

async function loadCart(userId: string) {
  return toCartResponse(await cartRepository.findByUserId(userId));
}

function limitReachedMessage(inCart: number, stock: number) {
  return stock < MAX_QUANTITY_PER_ITEM
    ? `You already have ${inCart} in your cart, and only ${stock} are in stock`
    : `You already have ${inCart} in your cart. The maximum per product is ${MAX_QUANTITY_PER_ITEM}`;
}

const MAX_ATTEMPTS = 5;

export const cartService = {
  getCart(userId: string) {
    return loadCart(userId);
  },

  async addItem(userId: string, { productId, quantity }: AddCartItemInput) {
    const product = await cartRepository.findPurchasableProduct(productId);
    if (!product) {
      throw new NotFoundError('Product not found');
    }

    const stock = product.inventory?.quantity ?? 0;
    if (stock <= 0) {
      throw new ConflictError('This product is out of stock');
    }

    // The most of this product one cart may hold
    const limit = Math.min(MAX_QUANTITY_PER_ITEM, stock);
    if (quantity > limit) {
      throw new ConflictError(`Only ${stock} left in stock`);
    }

    const { id: cartId } = await cartRepository.getOrCreate(userId);

    for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt++) {
      // 1. The product is already in the cart: add to it, with the limit inside the UPDATE
      if (
        await cartRepository.incrementIfWithinLimit(
          cartId,
          productId,
          quantity,
          limit,
        )
      ) {
        await cartRepository.touch(cartId);
        return loadCart(userId);
      }

      const existing = await cartRepository.findItem(cartId, productId);
      if (existing) {
        if (existing.quantity + quantity > limit) {
          throw new ConflictError(
            limitReachedMessage(existing.quantity, stock),
          );
        }
        continue; // it changed while we were looking: try again
      }

      // 2. A new line for this product
      if ((await cartRepository.countLines(cartId)) >= MAX_CART_LINES) {
        throw new ConflictError(
          `Your cart is full (maximum ${MAX_CART_LINES} different products)`,
        );
      }

      try {
        await cartRepository.createItem(cartId, productId, quantity);
        await cartRepository.touch(cartId);
        return loadCart(userId);
      } catch (err) {
        if (isPrismaError(err, 'P2002')) continue; // another request created the line first
        if (isPrismaError(err, 'P2003'))
          throw new NotFoundError('Product not found');
        throw err;
      }
    }

    throw new ConflictError('The cart is busy, please try again');
  },
};
