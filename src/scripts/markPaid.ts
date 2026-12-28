import 'dotenv/config';
import { env } from '../config/env';
import { prisma } from '../config/prisma';

// DEVELOPMENT ONLY. Until real payments exist (Week 7), this plays the role of the payment system.
async function main() {
  if (env.isProduction) {
    throw new Error('Refusing to run in production');
  }

  const orderId = process.argv[2];
  if (!orderId) {
    throw new Error('Usage: npm run dev:mark-paid -- <orderId>');
  }

  // Only a PENDING order can become PAID (the same rule as the transition table)
  const { count } = await prisma.order.updateMany({
    where: { id: orderId, status: 'PENDING' },
    data: { status: 'PAID', paidAt: new Date() },
  });

  console.log(
    count === 1
      ? `Order ${orderId} marked as PAID`
      : 'Nothing changed (the order does not exist or is not PENDING)',
  );
}

main()
  .catch((err) => {
    console.error(err);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
