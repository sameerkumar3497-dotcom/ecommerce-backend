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
};
