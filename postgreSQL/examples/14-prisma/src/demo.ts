import { Prisma } from './generated/prisma/client.js';
import { prisma } from './db.js';

const show = (label: string, v: unknown) =>
  console.log(`\n## ${label}\n` + JSON.stringify(v, (_k, x) => (typeof x === 'bigint' ? `${x}n` : x), 2));

// 1. Types: BigInt and Decimal
const kb = await prisma.product.findUniqueOrThrow({ where: { sku: 'KB-001' } });
console.log('## types', typeof kb.id, kb.id, kb.price.constructor.name, kb.price.toString(), kb.price.mul(3).toString());
try { JSON.stringify(kb); } catch (e: any) { console.log('JSON.stringify(product):', e.message); }

// 2. Filtering, sorting, select
show('cheap products', await prisma.product.findMany({
  where: { price: { lt: 100 }, tags: { has: 'mice' } },
  select: { sku: true, name: true, price: true },
  orderBy: { price: 'asc' },
}));

// 3. Nested write: order + items in one call (one transaction)
const order = await prisma.order.create({
  data: {
    customer: { connect: { email: 'asha@example.com' } },
    items: { create: [
      { product: { connect: { sku: 'KB-001' } }, quantity: 2, unitPrice: '89.99' },
      { product: { connect: { sku: 'MS-002' } }, quantity: 1, unitPrice: '24.50' },
    ] },
  },
  include: { items: { include: { product: { select: { sku: true } } } }, customer: { select: { fullName: true } } },
});
show('nested create', order);

// 4. Unique violation
try {
  await prisma.product.create({ data: { sku: 'KB-001', name: 'Dup', price: 1 } });
} catch (e) {
  if (e instanceof Prisma.PrismaClientKnownRequestError) show('P2002', { code: e.code, message: e.message.split('\n').at(-1), meta: e.meta });
}
// 5. Check violation (constraint added by hand in SQL)
try {
  await prisma.product.update({ where: { sku: 'CB-005' }, data: { stock: { decrement: 10_000 } } });
} catch (e: any) {
  show('check violation', { name: e.constructor.name, code: e.code, message: e.message.split('\n').filter(Boolean).at(-1), meta: e.meta });
}
// 6. Not found
try { await prisma.product.update({ where: { sku: 'NOPE' }, data: { stock: 1 } }); }
catch (e: any) { show('not found', { code: e.code, message: e.message.split('\n').filter(Boolean).at(-1) }); }

// 7. Raw SQL: tagged template = parameters; Unsafe = string
const q = "x' OR '1'='1";
const safe = await prisma.$queryRaw<{ sku: string }[]>`SELECT sku FROM products WHERE name = ${q}`;
const unsafe = await prisma.$queryRawUnsafe<{ sku: string }[]>(`SELECT sku FROM products WHERE name = '${q}'`);
show('raw', { safe: safe.length, unsafe: unsafe.length });
const agg = await prisma.$queryRaw<{ tag: string; n: bigint; revenue: Prisma.Decimal }[]>`
  SELECT t.tag, count(*) AS n, sum(oi.quantity * oi.unit_price) AS revenue
  FROM order_items oi JOIN products p ON p.id = oi.product_id, unnest(p.tags) AS t(tag)
  GROUP BY t.tag ORDER BY revenue DESC`;
show('raw aggregate', agg.map((r) => ({ tag: r.tag, n: r.n, nType: typeof r.n, revenue: r.revenue.toString() })));

await prisma.$disconnect();
