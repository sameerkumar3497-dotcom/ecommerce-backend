import {
  MAX_ORDER_TOTAL_PAISE,
  ORDER_EXPIRY_MINUTES,
  SHIPPING_FEE_PAISE,
} from '../config/limits';
import { prisma } from '../config/prisma';
import {
  toAdminOrderDetail,
  toAdminOrderListItem,
  toOrderListItem,
  toOrderResponse,
} from '../mappers/order.mapper';
import { orderRepository } from '../repositories/order.repository';
import type { OrderWithItems } from '../repositories/order.repository';
import type { CreateOrderInput } from '../schemas/order.schemas';
import type {
  ListAdminOrdersQuery,
  ListMyOrdersQuery,
} from '../schemas/orderQuery.schemas';
import {
  ConflictError,
  NotFoundError,
  ServiceUnavailableError,
} from '../utils/AppError';
import { isPrismaError } from '../utils/prismaErrors';
import { buildPagination } from '../utils/pagination';
import type { OrderStatus } from '@prisma/client';
import { CANCELLABLE_BY_CUSTOMER, sourcesOf } from '../utils/orderStatus';

type Shipping = CreateOrderInput['shipping'];
type Placed = { order: OrderWithItems; replayed: boolean };

type CartProblem = {
  productId: string;
  name: string;
  issue: 'PRODUCT_UNAVAILABLE' | 'OUT_OF_STOCK' | 'NOT_ENOUGH_STOCK';
  available: number;
};

const MAX_TX_ATTEMPTS = 3;
const busy = () =>
  new ServiceUnavailableError('The shop is busy, please try again');

// The same key must always mean the same request
function replay(existing: OrderWithItems, shipping: Shipping): Placed {
  const sameRequest =
    existing.shippingName === shipping.name &&
    existing.shippingPhone === shipping.phone &&
    existing.shippingLine1 === shipping.line1 &&
    (existing.shippingLine2 ?? undefined) === shipping.line2 &&
    existing.shippingCity === shipping.city &&
    existing.shippingState === shipping.state &&
    existing.shippingPostalCode === shipping.postalCode;

  if (!sameRequest) {
    throw new ConflictError(
      'This Idempotency-Key was already used with different details',
    );
  }
  return { order: existing, replayed: true };
}

// Everything inside prisma.$transaction(...) is ONE all-or-nothing unit
async function placeOrder(
  userId: string,
  shipping: Shipping,
  idempotencyKey?: string,
): Promise<Placed> {
  return prisma.$transaction(
    async (tx) => {
      // 1. Lock the cart row: other checkouts of this user wait here until we finish
      const cart = await orderRepository.lockCart(tx, userId);

      // 2. A retry of a checkout that already worked? Return that order, change nothing.
      //    Because we hold the cart lock, a parallel request with the same key waits
      //    for the first one to commit and then finds its order here.
      if (idempotencyKey) {
        const existing = await orderRepository.findByKey(
          tx,
          userId,
          idempotencyKey,
        );
        if (existing) return replay(existing, shipping);
      }

      if (!cart) throw new ConflictError('Your cart is empty');

      const items = await orderRepository.findCartItems(tx, cart.id);
      if (items.length === 0) throw new ConflictError('Your cart is empty');

      // 3. Lock the stock rows (fixed order) and read the up-to-date quantities
      const stockRows = await orderRepository.lockStock(
        tx,
        items.map((item) => item.productId),
      );
      const stockById = new Map(
        stockRows.map((row) => [row.product_id, row.quantity]),
      );

      // 4. Re-check every line now that we hold the locks, and report ALL problems at once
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

      // 5. Work out the amounts. This is the price SNAPSHOT: copied now, frozen forever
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

      // 6. Take the stock. The rows are locked by us, so nobody can interfere
      for (const line of lines) {
        await orderRepository.decrementStock(tx, line.productId, line.quantity);
      }

      // 7. Create the order and its items together
      const created = await orderRepository.createOrder(tx, {
        userId,
        idempotencyKey: idempotencyKey ?? null,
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

      // 8. Empty the cart (the cart row itself stays)
      await orderRepository.clearCart(tx, cart.id);

      return { order: created, replayed: false };
    },
    // Waiting buyers queue up behind a lock, so give the transaction room
    { maxWait: 10_000, timeout: 15_000 },
  );
}

// Runs transactional work again if the database rolled it back (deadlock or write conflict)
async function withTxRetries<T>(work: () => Promise<T>): Promise<T> {
  for (let attempt = 0; attempt < MAX_TX_ATTEMPTS; attempt++) {
    try {
      return await work();
    } catch (err) {
      if (isPrismaError(err, 'P2034')) continue;
      if (isPrismaError(err, 'P2028')) throw busy();
      throw err;
    }
  }
  throw busy();
}

// Cancels a PENDING order and puts its stock back, all in ONE transaction.
// The Week 9 "expired orders" job will reuse this by calling it without an owner.
async function cancelOrder(
  orderId: string,
  ownerId?: string,
): Promise<OrderWithItems> {
  return prisma.$transaction(
    async (tx) => {
      // 1. Lock the order. A second cancel of the same order waits here until we finish
      const locked = await orderRepository.lockOrder(tx, orderId, ownerId);
      if (!locked) throw new NotFoundError('Order not found');

      // 2. Already cancelled: repeating the request is harmless, and stock is NOT restored again
      if (locked.status === 'CANCELLED') {
        return orderRepository.findWithItems(tx, orderId);
      }

      // 3. Only some states can be cancelled
      if (!CANCELLABLE_BY_CUSTOMER.includes(locked.status)) {
        throw new ConflictError('This order can no longer be cancelled');
      }

      // 4. Lock the stock rows in the same order as checkout does, then put the stock back
      const items = await orderRepository.findOrderItems(tx, orderId);
      if (items.length > 0) {
        await orderRepository.lockStock(
          tx,
          items.map((item) => item.productId),
        );
        for (const item of items) {
          await orderRepository.incrementStock(
            tx,
            item.productId,
            item.quantity,
          );
        }
      }

      // 5. Mark the order cancelled
      return orderRepository.cancel(tx, orderId);
    },
    { maxWait: 10_000, timeout: 15_000 },
  );
}

async function loadAdminOrder(id: string) {
  const order = await orderRepository.adminFindById(id);
  if (!order) {
    throw new NotFoundError('Order not found');
  }
  return toAdminOrderDetail(order);
}

export const orderService = {
  async checkout(
    userId: string,
    { shipping }: CreateOrderInput,
    idempotencyKey?: string,
  ) {
    for (let attempt = 0; attempt < MAX_TX_ATTEMPTS; attempt++) {
      try {
        const { order, replayed } = await placeOrder(
          userId,
          shipping,
          idempotencyKey,
        );
        return { order: toOrderResponse(order), replayed };
      } catch (err) {
        // P2034: the database rolled us back (deadlock or write conflict). Safe to retry
        if (isPrismaError(err, 'P2034')) continue;
        // P2028: the transaction could not start or ran out of time
        if (isPrismaError(err, 'P2028')) throw busy();

        // Last line of defence: the unique (user, key) rule refused a duplicate
        if (idempotencyKey && isPrismaError(err, 'P2002')) {
          const existing = await orderRepository.findByKey(
            prisma,
            userId,
            idempotencyKey,
          );
          if (existing) {
            const { order } = replay(existing, shipping);
            return { order: toOrderResponse(order), replayed: true };
          }
        }
        throw err;
      }
    }
    throw busy();
  },

  // ----- Customer -----

  async listMine(userId: string, query: ListMyOrdersQuery) {
    const [rows, total] = await orderRepository.listForUser(userId, query);
    return {
      orders: rows.map(toOrderListItem),
      pagination: buildPagination(total, query.page, query.limit),
    };
  },

  // Someone else's order gets exactly the same answer as an order that does not exist
  async getMine(userId: string, id: string) {
    const order = await orderRepository.findForUser(userId, id);
    if (!order) {
      throw new NotFoundError('Order not found');
    }
    return toOrderResponse(order);
  },

  // ----- Admin -----

  async adminList(query: ListAdminOrdersQuery) {
    const [rows, total] = await orderRepository.adminList(query);
    return {
      orders: rows.map(toAdminOrderListItem),
      pagination: buildPagination(total, query.page, query.limit),
    };
  },

  async adminGet(id: string) {
    const order = await orderRepository.adminFindById(id);
    if (!order) {
      throw new NotFoundError('Order not found');
    }
    return toAdminOrderDetail(order);
  },

  async cancelMine(userId: string, id: string) {
    const order = await withTxRetries(() => cancelOrder(id, userId));
    return toOrderResponse(order);
  },

  // Ship or deliver. One conditional UPDATE decides, so parallel requests cannot both "win"
  async adminUpdateStatus(
    id: string,
    target: Extract<OrderStatus, 'SHIPPED' | 'DELIVERED'>,
  ) {
    const now = new Date();
    const data =
      target === 'SHIPPED'
        ? { status: target, shippedAt: now }
        : { status: target, deliveredAt: now };

    const changed = await orderRepository.transition(
      id,
      sourcesOf(target),
      data,
    );

    if (!changed) {
      const current = await orderRepository.findStatus(id);
      if (!current) throw new NotFoundError('Order not found');

      // Already in the requested state: repeating the request is harmless
      if (current.status !== target) {
        throw new ConflictError(
          `Cannot move an order from ${current.status} to ${target}`,
        );
      }
    }

    return loadAdminOrder(id);
  },
};
