import { MAX_CART_LINES, MAX_QUANTITY_PER_ITEM } from '../config/limits';
import { toCartResponse } from '../mappers/cart.mapper';
import { cartRepository } from '../repositories/cart.repository';
import type { AddCartItemInput, MergeCartInput } from '../schemas/cart.schemas';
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

type MergeSkipReason = 'NOT_FOUND' | 'OUT_OF_STOCK' | 'CART_FULL';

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

  // Sets an exact quantity for a product that is already in the cart
  async setItemQuantity(userId: string, productId: string, quantity: number) {
    const notInCart = () => new NotFoundError('Item not found in your cart');

    const cart = await cartRepository.findCartId(userId);
    if (!cart) throw notInCart();

    const existing = await cartRepository.findItem(cart.id, productId);
    if (!existing) throw notInCart();

    const product = await cartRepository.findPurchasableProduct(productId);
    const stock = product?.inventory?.quantity ?? 0;
    if (!product || stock <= 0) {
      throw new ConflictError(
        'This product is no longer available. Remove it from your cart',
      );
    }

    // Zod already limits the quantity to 10, so exceeding this means the stock is lower
    if (quantity > Math.min(MAX_QUANTITY_PER_ITEM, stock)) {
      throw new ConflictError(`Only ${stock} left in stock`);
    }

    // The line may have been removed since we looked, so check the result
    if (!(await cartRepository.setItemQuantity(cart.id, productId, quantity))) {
      throw notInCart();
    }

    await cartRepository.touch(cart.id);
    return loadCart(userId);
  },

  // Removing something that is not there is not an error: the end result is the same
  async removeItem(userId: string, productId: string) {
    const cart = await cartRepository.findCartId(userId);
    if (cart) {
      await cartRepository.deleteItem(cart.id, productId);
      await cartRepository.touch(cart.id);
    }
    return loadCart(userId);
  },

  async clear(userId: string) {
    const cart = await cartRepository.findCartId(userId);
    if (cart) {
      await cartRepository.deleteAllItems(cart.id);
      await cartRepository.touch(cart.id);
    }
    return loadCart(userId);
  },

  async mergeGuestCart(userId: string, { items }: MergeCartInput) {
    // 1. Combine duplicate products, keeping the larger quantity
    const wanted = new Map<string, number>();
    for (const { productId, quantity } of items) {
      wanted.set(productId, Math.max(wanted.get(productId) ?? 0, quantity));
    }

    const skipped: { productId: string; reason: MergeSkipReason }[] = [];
    const adjusted: {
      productId: string;
      requested: number;
      applied: number;
    }[] = [];
    let merged = 0;

    // 2. Which of these products can be bought right now, and how many are in stock?
    const products = await cartRepository.findPurchasableProducts([
      ...wanted.keys(),
    ]);
    const stockById = new Map(
      products.map((p) => [p.id, p.inventory?.quantity ?? 0]),
    );

    const candidates: {
      productId: string;
      requested: number;
      applied: number;
    }[] = [];
    for (const [productId, requested] of wanted) {
      const stock = stockById.get(productId);
      if (stock === undefined) {
        skipped.push({ productId, reason: 'NOT_FOUND' });
      } else if (stock <= 0) {
        skipped.push({ productId, reason: 'OUT_OF_STOCK' });
      } else {
        // Cap the quantity: never more than the per-product limit or the stock
        const applied = Math.min(requested, MAX_QUANTITY_PER_ITEM, stock);
        candidates.push({ productId, requested, applied });
      }
    }

    // 3. Only touch the database if there is something to merge (no empty carts get created)
    if (candidates.length > 0) {
      const { id: cartId } = await cartRepository.getOrCreate(userId);
      const inCart = new Set(
        (await cartRepository.findItems(cartId)).map((i) => i.productId),
      );
      let freeSlots = MAX_CART_LINES - inCart.size;

      for (const { productId, requested, applied } of candidates) {
        let created = false;

        if (!inCart.has(productId)) {
          if (freeSlots <= 0) {
            skipped.push({ productId, reason: 'CART_FULL' });
            continue;
          }
          created = await cartRepository.createItemIfAbsent(
            cartId,
            productId,
            applied,
          );
          if (created) freeSlots--;
        }

        if (!created) {
          // The line already exists (or another request just created it): raise it, never lower it
          await cartRepository.raiseItemQuantity(cartId, productId, applied);
        }

        merged++;
        if (applied < requested) {
          adjusted.push({ productId, requested, applied });
        }
      }

      await cartRepository.touch(cartId);
    }

    return {
      cart: await loadCart(userId),
      merge: { merged, adjusted, skipped },
    };
  },
};
