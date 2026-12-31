import { prisma } from '../config/prisma';

export const paymentRepository = {
  // Ownership is part of the query: someone else's order simply does not exist
  findOrderForPayment(userId: string, orderId: string) {
    return prisma.order.findFirst({
      where: { id: orderId, userId },
      select: {
        id: true,
        orderNumber: true,
        status: true,
        totalPaise: true,
        expiresAt: true,
        shippingName: true,
        shippingPhone: true,
        user: { select: { email: true } },
        _count: { select: { payments: true } },
      },
    });
  },

  create(data: {
    id: string;
    orderId: string;
    razorpayOrderId: string;
    amountPaise: number;
  }) {
    return prisma.payment.create({
      data,
      select: { id: true, status: true, amountPaise: true, currency: true },
    });
  },

  // The payment attempt for a Razorpay order, only if the order belongs to this user
  findByRazorpayOrderIdForUser(userId: string, razorpayOrderId: string) {
    return prisma.payment.findFirst({
      where: { razorpayOrderId, order: { userId } },
      select: {
        id: true,
        status: true,
        razorpayPaymentId: true,
        order: { select: { id: true, status: true } },
      },
    });
  },

  // Moves a payment forward to AUTHORIZED, but only from CREATED or FAILED.
  // One conditional UPDATE: it can never pull a CAPTURED payment backwards.
  async markAuthorized(
    razorpayOrderId: string,
    razorpayPaymentId: string,
    razorpaySignature: string,
  ): Promise<boolean> {
    const { count } = await prisma.payment.updateMany({
      where: { razorpayOrderId, status: { in: ['CREATED', 'FAILED'] } },
      data: {
        status: 'AUTHORIZED',
        razorpayPaymentId,
        razorpaySignature,
        authorizedAt: new Date(),
      },
    });
    return count === 1;
  },
};
