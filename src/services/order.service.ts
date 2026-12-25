import {
  MAX_ORDER_TOTAL_PAISE,
  ORDER_EXPIRY_MINUTES,
  SHIPPING_FEE_PAISE,
} from '../config/limits';
import { prisma } from '../config/prisma';
import { toOrderResponse } from '../mappers/order.mapper';
import { orderRepository } from '../repositories/order.repository';
import type { CreateOrderInput } from '../schemas/order.schemas';
import { ConflictError, ServiceUnavailableError } from '../utils/AppError';
import { isPrismaError } from '../utils/prismaErrors';

type CartProblem = {
  productId: string;
  name: string;
  issue: 'PRODUCT_UNAVAILABLE' | 'OUT_OF_STOCK' | 'NOT_ENOUGH_STOCK';
  available: number;
};

const MAX_TX_ATTEMPTS = 3;
const busy = () =>
  new ServiceUnavailableError('The shop is busy, please try again');

// Everything inside prisma.$transaction(...) is ONE all-or-nothing unit
async function placeOrder(
  userId: string,
  shipping: CreateOrderInput['shipping'],
) {
  const order = await prisma.$transaction(
    async (tx) => {
      // 1. Lock the cart row: a double-click on "Place order" runs one checkout after the other
      const cart = await orderRepository.lockCart(tx, userId);
      if (!cart) throw new ConflictError('Your cart is empty');

      const items = await orderRepository.findCartItems(tx, cart.id);
      if (items.length === 0) throw new ConflictError('Your cart is empty');

      // 2. Lock the stock rows (fixed order) and read the up-to-date quantities
      const stockRows = await orderRepository.lockStock(
        tx,
        items.map((item) => item.productId),
      );
      const stockById = new Map(
        stockRows.map((row) => [row.product_id, row.quantity]),
      );

      // 3. Re-check every line now that we hold the locks, and report ALL problems at once
      const problems: CartProblem[] = [];
      for (const item of items) {
        const available = stockById.get(item.productId) ?? 0;
        const base = { productId: item.productId, name: item.product.name };

        if (!item.product.isActive) {
          problems.push({
            ...base,
            issue: 'PRODUCT_UNAVAILABLE',
            available: 0,
          });
        } else if (available <= 0) {
          problems.push({ ...base, issue: 'OUT_OF_STOCK', available: 0 });
        } else if (available < item.quantity) {
          problems.push({ ...base, issue: 'NOT_ENOUGH_STOCK', available });
        }
      }
      if (problems.length > 0) {
        throw new ConflictError(
          'Some items in your cart are no longer available',
          problems,
        );
      }

      // 4. Work out the amounts. This is the price SNAPSHOT: copied now, frozen forever
      const lines = items.map((item) => ({
        productId: item.productId,
        productName: item.product.name,
        unitPricePaise: item.product.pricePaise,
        quantity: item.quantity,
        lineTotalPaise: item.product.pricePaise * item.quantity,
      }));
      const subtotalPaise = lines.reduce(
        (sum, line) => sum + line.lineTotalPaise,
        0,
      );
      if (subtotalPaise > MAX_ORDER_TOTAL_PAISE) {
        throw new ConflictError(
          'This order is too large. Please split it into smaller orders',
        );
      }

      // 5. Take the stock. The rows are locked by us, so nobody can interfere
      for (const line of lines) {
        await orderRepository.decrementStock(tx, line.productId, line.quantity);
      }

      // 6. Create the order and its items together
      const created = await orderRepository.createOrder(tx, {
        userId,
        subtotalPaise,
        shippingFeePaise: SHIPPING_FEE_PAISE,
        totalPaise: subtotalPaise + SHIPPING_FEE_PAISE,
        shippingName: shipping.name,
        shippingPhone: shipping.phone,
        shippingLine1: shipping.line1,
        shippingLine2: shipping.line2 ?? null,
        shippingCity: shipping.city,
        shippingState: shipping.state,
        shippingPostalCode: shipping.postalCode,
        expiresAt: new Date(Date.now() + ORDER_EXPIRY_MINUTES * 60_000),
        items: { create: lines },
      });

      // 7. Empty the cart (the cart row itself stays)
      await orderRepository.clearCart(tx, cart.id);

      return created;
    },
    // Waiting buyers queue up behind a lock, so give the transaction room
    { maxWait: 10_000, timeout: 15_000 },
  );

  return toOrderResponse(order);
}

export const orderService = {
  async checkout(userId: string, { shipping }: CreateOrderInput) {
    for (let attempt = 0; attempt < MAX_TX_ATTEMPTS; attempt++) {
      try {
        return await placeOrder(userId, shipping);
      } catch (err) {
        // P2034: the database rolled us back (deadlock or write conflict). Safe to retry
        if (isPrismaError(err, 'P2034')) continue;
        // P2028: the transaction could not start or ran out of time
        if (isPrismaError(err, 'P2028')) throw busy();
        throw err;
      }
    }
    throw busy();
  },
};
