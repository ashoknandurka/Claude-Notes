import { prisma } from './db.js';

let count = 0; let log: string[] = [];
prisma.$on('query', (e) => { count++; log.push(e.query.replace(/"public"\./g, '').slice(0, 150)); });
const measure = async (label: string, fn: () => Promise<unknown>) => {
  count = 0; log = [];
  await fn();
  console.log(`\n## ${label}: ${count} queries`); log.forEach((q) => console.log('  ' + q));
};

await prisma.customer.createMany({ data: Array.from({ length: 8 }, (_, i) => ({ email: `user${i + 3}@example.com`, fullName: `User ${i + 3}` })), skipDuplicates: true });
// N+1: lazy loop vs include
await measure('N+1 loop', async () => {
  const customers = await prisma.customer.findMany();
  for (const c of customers) await prisma.order.findMany({ where: { customerId: c.id } });
});
// With previewFeatures = ["relationJoins"], include uses the 'join' strategy by default (one query);
// 'query' runs one query per relation level with IN (...) lists.
await measure('include (join strategy)', () => prisma.customer.findMany({ include: { orders: { include: { items: true } } } }));
await measure('include (query strategy)', () =>
  prisma.customer.findMany({ relationLoadStrategy: 'query', include: { orders: { include: { items: true } } } }));

// Cursor pagination
await measure('cursor page', () => prisma.product.findMany({ take: 2, skip: 1, cursor: { id: 3n }, orderBy: { id: 'asc' } }));

// Interactive transaction
await measure('interactive transaction', () => prisma.$transaction(async (tx) => {
  const p = await tx.product.findUniqueOrThrow({ where: { sku: 'DK-004' } });
  await tx.product.update({ where: { id: p.id }, data: { stock: { decrement: 1 } } });
}));
await prisma.$disconnect();
