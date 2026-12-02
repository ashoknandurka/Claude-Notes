// file: demos/prisma-demo.ts      run: node demos/prisma-demo.ts   (after: npx prisma generate)
import { PrismaPg } from '@prisma/adapter-pg';
import { Prisma, PrismaClient } from '../src/generated/prisma/client.ts';
import { seedPg } from './pg-seed.js';

const { pool, url } = await seedPg('shop_prisma_demo');
await pool.end();

let queries = 0;
const prisma = new PrismaClient({ adapter: new PrismaPg({ connectionString: url, max: 5 }), log: [{ emit: 'event', level: 'query' }] });
prisma.$on('query', () => { queries++; });

// 1. Typed queries: select only what you need.
const cheap = await prisma.product.findMany({
  where: { category: 'books', priceInCents: { lte: 500 } },
  select: { id: true, name: true, priceInCents: true },
  orderBy: [{ priceInCents: 'asc' }, { id: 'asc' }],
  take: 3,
});
console.log('1. cheap books:', cheap);

// 2. Relations: orders with their items and product names. relationJoins makes this one SQL query.
queries = 0;
const orders = await prisma.order.findMany({
  take: 2, orderBy: { id: 'asc' },
  relationLoadStrategy: 'join',
  select: { id: true, items: { select: { quantity: true, product: { select: { name: true } } } } },
});
console.log('2. orders with items:', JSON.stringify(orders, (k, v) => (typeof v === 'bigint' ? Number(v) : v)), '| SQL queries:', queries);

// 3. An interactive transaction: the same "check and decrement stock" as the pg version.
async function placeOrder(userId: bigint, productId: bigint, quantity: number) {
  return prisma.$transaction(async (tx) => {
    const updated = await tx.product.updateMany({ where: { id: productId, stock: { gte: quantity } }, data: { stock: { decrement: quantity } } });
    if (updated.count === 0) throw new Error('OUT_OF_STOCK');
    const product = await tx.product.findUniqueOrThrow({ where: { id: productId }, select: { name: true, priceInCents: true } });
    return tx.order.create({
      data: { userId, totalInCents: product.priceInCents * quantity, items: { create: [{ productId, name: product.name, priceInCents: product.priceInCents, quantity }] } },
      select: { id: true, totalInCents: true },
    });
  });
}
await prisma.product.update({ where: { id: 1n }, data: { stock: 2 } });
const results = await Promise.allSettled([1, 2, 3, 4, 5].map(() => placeOrder(9n, 1n, 1)));
console.log('3. five buyers, stock 2:', results.map((r) => (r.status === 'fulfilled' ? 'ok' : r.reason.message)).join(', '));

// 4. Errors have codes. P2002 = unique constraint, P2025 = record not found.
await prisma.product.create({ data: { name: 'product 1', priceInCents: 1, category: 'books' } })
  .catch((e) => console.log('4. duplicate:', e instanceof Prisma.PrismaClientKnownRequestError ? e.code : e.name));
await prisma.product.update({ where: { id: 999_999n }, data: { stock: 1 } }).catch((e) => console.log('   missing row:', e.code));

// 5. Raw SQL: the tagged template sends values as parameters; $queryRawUnsafe with concatenation does not.
const input = "x' OR '1'='1";
const safe = await prisma.$queryRaw<{ n: bigint }[]>`SELECT count(*) AS n FROM products WHERE name = ${input}`;
const unsafe = await prisma.$queryRawUnsafe<{ n: bigint }[]>(`SELECT count(*) AS n FROM products WHERE name = '${input}'`);
console.log('5. $queryRaw:', Number(safe[0].n), 'rows | $queryRawUnsafe with concatenation:', Number(unsafe[0].n), 'rows');
await prisma.$disconnect();
