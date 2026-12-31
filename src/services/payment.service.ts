import { randomUUID } from 'node:crypto';
import {
  MAX_PAYMENT_ATTEMPTS,
  MIN_ONLINE_PAYMENT_PAISE,
} from '../config/limits';
import { logger } from '../config/logger';
import { getRazorpayCredentials } from '../config/razorpay';
import { paymentRepository } from '../repositories/payment.repository';
import type { VerifyPaymentInput } from '../schemas/payment.schemas';
import {
  BadRequestError,
  ConflictError,
  NotFoundError,
} from '../utils/AppError';
import { isPrismaError } from '../utils/prismaErrors';
import { hmacSha256Hex, signaturesMatch } from '../utils/signature';
import { razorpayApi } from './razorpayApi.service';

const SHOP_NAME = 'Demo Shop';

type FoundPayment = NonNullable<
  Awaited<ReturnType<typeof paymentRepository.findByRazorpayOrderIdForUser>>
>;

function toVerifyResponse(payment: FoundPayment) {
  return {
    verified: true,
    payment: { id: payment.id, status: payment.status },
    order: { id: payment.order.id, status: payment.order.status },
  };
}

export const paymentService = {
  async createPayment(userId: string, orderId: string) {
    // Fails with 503 when there are no keys, before we do anything else
    const { keyId } = getRazorpayCredentials();

    // 1. The order must be mine, unpaid, not expired, big enough, and not over-attempted
    const order = await paymentRepository.findOrderForPayment(userId, orderId);
    if (!order) {
      throw new NotFoundError('Order not found');
    }
    if (order.status !== 'PENDING') {
      throw new ConflictError(
        order.status === 'PAID'
          ? 'This order is already paid'
          : 'This order cannot be paid',
      );
    }
    if (order.expiresAt <= new Date()) {
      throw new ConflictError(
        'This order has expired. Please place a new order',
      );
    }
    if (order.totalPaise < MIN_ONLINE_PAYMENT_PAISE) {
      throw new ConflictError(
        'The order total is below the minimum online payment of Rs 1',
      );
    }
    if (order._count.payments >= MAX_PAYMENT_ATTEMPTS) {
      throw new ConflictError('Too many payment attempts for this order');
    }

    // 2. Ask Razorpay for an order of exactly this amount. No database transaction is open
    //    here: a slow call must never hold locks. The payment's id is the Razorpay "receipt"
    const paymentId = randomUUID();
    const razorpayOrder = await razorpayApi.createOrder({
      amountPaise: order.totalPaise,
      receipt: paymentId,
      notes: { orderId: order.id, orderNumber: String(order.orderNumber) },
    });

    // 3. Remember this attempt
    let payment;
    try {
      payment = await paymentRepository.create({
        id: paymentId,
        orderId: order.id,
        razorpayOrderId: razorpayOrder.id,
        amountPaise: order.totalPaise,
      });
    } catch (err) {
      // Razorpay has an unused order that we do not know about. Harmless, but worth a loud log
      logger.error(
        { err, razorpayOrderId: razorpayOrder.id, orderId: order.id },
        'Razorpay order created but the payment row could not be saved',
      );
      throw err;
    }

    // 4. What the Checkout window needs. The key ID is public. The key secret never leaves the server
    return {
      payment: {
        id: payment.id,
        status: payment.status,
        razorpayOrderId: razorpayOrder.id,
        keyId,
        amountPaise: payment.amountPaise,
        currency: payment.currency,
        checkout: {
          name: SHOP_NAME,
          description: `Order #${order.orderNumber}`,
          prefill: {
            name: order.shippingName,
            email: order.user.email,
            contact: order.shippingPhone,
          },
        },
      },
    };
  },

  // Checks the browser's proof of payment. This does NOT mark the order as paid:
  // only the webhook (Step 4), straight from Razorpay's servers, does that.
  async verifyPayment(userId: string, input: VerifyPaymentInput) {
    const { keySecret } = getRazorpayCredentials();

    // 1. Ownership is part of the lookup. Someone else's payment "does not exist"
    const payment = await paymentRepository.findByRazorpayOrderIdForUser(
      userId,
      input.razorpayOrderId,
    );
    if (!payment) {
      throw new NotFoundError('Payment not found');
    }

    // 2. Recompute the signature ourselves and compare it in constant time
    const expected = hmacSha256Hex(
      keySecret,
      `${input.razorpayOrderId}|${input.razorpayPaymentId}`,
    );
    if (!signaturesMatch(expected, input.razorpaySignature)) {
      logger.warn({ paymentId: payment.id }, 'Invalid payment signature');
      throw new BadRequestError('Invalid payment signature');
    }

    // 3. Repeating a verification is harmless. A different payment id is a conflict
    const differentPayment = (p: FoundPayment) =>
      p.razorpayPaymentId !== null &&
      p.razorpayPaymentId !== input.razorpayPaymentId;

    if (payment.status === 'AUTHORIZED' || payment.status === 'CAPTURED') {
      if (differentPayment(payment)) {
        throw new ConflictError(
          'This payment attempt already has a different payment',
        );
      }
      return toVerifyResponse(payment);
    }

    // 4. Record it: CREATED or FAILED moves forward to AUTHORIZED (one conditional UPDATE)
    try {
      await paymentRepository.markAuthorized(
        input.razorpayOrderId,
        input.razorpayPaymentId,
        input.razorpaySignature,
      );
    } catch (err) {
      if (isPrismaError(err, 'P2002')) {
        throw new ConflictError(
          'This payment was already used for another attempt',
        );
      }
      throw err;
    }

    // 5. Read it again: the webhook may have moved it further in the meantime
    const current = await paymentRepository.findByRazorpayOrderIdForUser(
      userId,
      input.razorpayOrderId,
    );
    if (!current) {
      throw new NotFoundError('Payment not found');
    }
    if (differentPayment(current)) {
      throw new ConflictError(
        'This payment attempt already has a different payment',
      );
    }
    return toVerifyResponse(current);
  },
};
