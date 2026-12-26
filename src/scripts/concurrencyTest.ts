import { randomUUID } from 'node:crypto';
import { env } from '../config/env';
import { prisma } from '../config/prisma';
import { signAccessToken } from '../utils/tokens';

type Scenario = { description: string; stocks: number[]; reverseHalf: boolean };

const scenarios: Record<string, Scenario> = {
  'last-item': {
    description: 'one product with stock 1: exactly one buyer may win',
    stocks: [1],
    reverseHalf: false,
  },
  'limited-stock': {
    description: 'one product with stock 10: exactly ten buyers may win',
    stocks: [10],
    reverseHalf: false,
  },
  'two-products': {
    description:
      'two products with plenty of stock, carts built in opposite orders (a deadlock trap): everyone must win',
    stocks: [100, 100],
    reverseHalf: true,
  },
};

const BASE_URL = process.env.BASE_URL ?? `http://localhost:${env.port}`;
const EMAIL_DOMAIN = '@concurrency.test';
const SLUG_PREFIX = 'concurrency-test-';

// Removes everything this script creates (and leftovers from an aborted run).
// Orders must go first: users and products with orders cannot be deleted.
async function cleanup() {
  await prisma.order.deleteMany({
    where: { user: { email: { endsWith: EMAIL_DOMAIN } } },
  });
  await prisma.user.deleteMany({
    where: { email: { endsWith: EMAIL_DOMAIN } },
  });
  await prisma.product.deleteMany({
    where: { slug: { startsWith: SLUG_PREFIX } },
  });
  await prisma.category.deleteMany({
    where: { slug: { startsWith: SLUG_PREFIX } },
  });
}

async function main() {
  if (env.isProduction) {
    throw new Error('Refusing to run in production');
  }

  const name = process.argv[2] ?? 'last-item';
  const scenario = scenarios[name];
  if (!scenario) {
    console.error(
      `Unknown scenario "${name}". Choose one of: ${Object.keys(scenarios).join(', ')}`,
    );
    process.exitCode = 1;
    return;
  }

  const buyers = Number(process.argv[3] ?? 50);
  if (!Number.isInteger(buyers) || buyers < 2 || buyers > 500) {
    console.error('The number of buyers must be a whole number from 2 to 500');
    process.exitCode = 1;
    return;
  }

  try {
    await fetch(`${BASE_URL}/health`);
  } catch {
    console.error(
      `Cannot reach ${BASE_URL}. Start the server first with: npm run dev`,
    );
    process.exitCode = 1;
    return;
  }

  await cleanup();

  try {
    const stamp = Date.now();

    // ----- Setup: products, buyers, carts -----
    const category = await prisma.category.create({
      data: {
        name: `Concurrency Test ${stamp}`,
        slug: `${SLUG_PREFIX}${stamp}`,
      },
    });

    const products: { id: string }[] = [];
    for (const [index, stock] of scenario.stocks.entries()) {
      products.push(
        await prisma.product.create({
          data: {
            name: `Concurrency Test Item ${index + 1}`,
            slug: `${SLUG_PREFIX}${stamp}-${index + 1}`,
            description: 'Created by the concurrency test',
            pricePaise: 10000,
            categoryId: category.id,
            inventory: { create: { quantity: stock } },
          },
          select: { id: true },
        }),
      );
    }

    const users = Array.from({ length: buyers }, (_, i) => ({
      id: randomUUID(),
      email: `buyer-${stamp}-${i}${EMAIL_DOMAIN}`,
    }));
    await prisma.user.createMany({
      data: users.map((user, i) => ({
        id: user.id,
        name: `Buyer ${i + 1}`,
        email: user.email,
        passwordHash: 'not-a-real-hash',
      })),
    });

    const carts = users.map((user) => ({ id: randomUUID(), userId: user.id }));
    await prisma.cart.createMany({ data: carts });

    const base = Date.now();
    await prisma.cartItem.createMany({
      data: carts.flatMap((cart, i) => {
        // Every second buyer adds the products in the opposite order
        const ordered =
          scenario.reverseHalf && i % 2 === 1
            ? [...products].reverse()
            : products;
        return ordered.map((product, k) => ({
          cartId: cart.id,
          productId: product.id,
          quantity: 1,
          createdAt: new Date(base + k),
        }));
      }),
    });

    // ----- The race: everybody checks out at the same moment -----
    console.log(`Scenario "${name}": ${scenario.description}`);
    console.log(`${buyers} buyers will check out at the same moment...\n`);

    const body = JSON.stringify({
      shipping: {
        name: 'Test Buyer',
        phone: '9876543210',
        line1: '12 Test Street',
        city: 'Test City',
        state: 'Test State',
        postalCode: '110001',
      },
    });

    let release!: () => void;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });

    const requests = users.map(async (user) => {
      const token = signAccessToken(user.id, 'CUSTOMER');
      await gate; // every request waits here, then they all start together
      try {
        const response = await fetch(`${BASE_URL}/orders`, {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${token}`,
            'Content-Type': 'application/json',
          },
          body,
        });
        return response.status;
      } catch {
        return 0; // the connection itself failed
      }
    });

    await new Promise((resolve) => setTimeout(resolve, 300)); // let every request reach the gate
    const startedAt = performance.now();
    release();
    const statuses = await Promise.all(requests);
    const elapsedMs = Math.round(performance.now() - startedAt);

    // ----- Verify the invariants -----
    const counts = new Map<number, number>();
    for (const status of statuses)
      counts.set(status, (counts.get(status) ?? 0) + 1);
    const summary = [...counts.entries()]
      .sort(([a], [b]) => a - b)
      .map(([status, count]) => `${status} x${count}`)
      .join(', ');
    console.log(`Responses: ${summary}   (finished in ${elapsedMs} ms)\n`);

    const userIds = users.map((user) => user.id);
    const productIds = products.map((product) => product.id);
    const created = counts.get(201) ?? 0;
    const expectedCreated = Math.min(buyers, ...scenario.stocks);

    const ordersInDb = await prisma.order.count({
      where: { userId: { in: userIds } },
    });
    const inventory = await prisma.inventory.findMany({
      where: { productId: { in: productIds } },
      select: { productId: true, quantity: true },
    });
    const sold = await prisma.orderItem.groupBy({
      by: ['productId'],
      where: { order: { userId: { in: userIds } } },
      _sum: { quantity: true },
    });
    const cartLinesLeft = await prisma.cartItem.count({
      where: { cart: { userId: { in: userIds } } },
    });

    const checks: [string, boolean][] = [
      [
        'only 201 and 409 responses (no crashes, no "busy" errors)',
        statuses.every((status) => status === 201 || status === 409),
      ],
      [
        `successful checkouts: ${created} (expected ${expectedCreated})`,
        created === expectedCreated,
      ],
      [
        `orders in the database: ${ordersInDb} (expected ${created})`,
        ordersInDb === created,
      ],
    ];

    products.forEach((product, i) => {
      const initial = scenario.stocks[i] ?? 0;
      const expectedLeft = initial - expectedCreated;
      const left = inventory.find(
        (row) => row.productId === product.id,
      )?.quantity;
      const unitsSold =
        sold.find((row) => row.productId === product.id)?._sum.quantity ?? 0;

      checks.push([
        `product ${i + 1}: stock left ${left} (expected ${expectedLeft}, never negative)`,
        left === expectedLeft && expectedLeft >= 0,
      ]);
      checks.push([
        `product ${i + 1}: units sold ${unitsSold} = units taken from stock ${initial - (left ?? 0)}`,
        unitsSold === initial - (left ?? 0),
      ]);
    });

    const expectedCartLines = (buyers - created) * products.length;
    checks.push([
      `carts of failed checkouts untouched, winners emptied: ${cartLinesLeft} lines (expected ${expectedCartLines})`,
      cartLinesLeft === expectedCartLines,
    ]);

    let failed = 0;
    for (const [label, ok] of checks) {
      console.log(`${ok ? 'PASS' : 'FAIL'}  ${label}`);
      if (!ok) failed++;
    }

    console.log(
      failed === 0 ? '\nAll checks passed' : `\n${failed} check(s) FAILED`,
    );
    if (failed > 0) process.exitCode = 1;
  } finally {
    await cleanup();
  }
}

main()
  .catch((err) => {
    console.error(err);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
