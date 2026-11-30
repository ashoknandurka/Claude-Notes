import { and, asc, desc, eq, gte, lt, sql, arrayContains } from 'drizzle-orm';
import { db, pool } from './db.js';
import { customers, orderItems, orders, products } from './schema.js';
const show = (l: string, v: unknown) => console.log(`\n## ${l}\n` + JSON.stringify(v, null, 2));

// 1. Types
const [kb] = await db.select().from(products).where(eq(products.sku, 'KB-001'));
console.log('## types', typeof kb.id, kb.id, typeof kb.price, kb.price, kb.updatedAt instanceof Date);

// 2. SQL-like builder
show('cheap mice', await db.select({ sku: products.sku, name: products.name, price: products.price })
  .from(products).where(and(lt(products.price, '100'), arrayContains(products.tags, ['mice']))).orderBy(asc(products.price)));

// 3. Show the SQL without running it
console.log('\n## toSQL', db.select({ id: products.id }).from(products).orderBy(desc(products.createdAt), desc(products.id)).limit(20).toSQL());

// 4. Transaction: order + items + stock
const order = await db.transaction(async (tx) => {
  const [o] = await tx.insert(orders).values({ customerId: 1 }).returning();
  await tx.insert(orderItems).values([
    { orderId: o.id, productId: 1, quantity: 2, unitPrice: '89.99' },
    { orderId: o.id, productId: 2, quantity: 1, unitPrice: '24.50' },
  ]);
  const updated = await tx.update(products).set({ stock: sql`${products.stock} - 2` })
    .where(and(eq(products.id, 1), gte(products.stock, 2))).returning({ stock: products.stock });
  if (updated.length === 0) tx.rollback();
  return o;
});
show('order', order);

// 5. Relational queries: nested result, one SQL statement
show('relational query', await db.query.orders.findMany({
  columns: { id: true, status: true },
  with: { customer: { columns: { fullName: true } }, items: { columns: { quantity: true, unitPrice: true }, with: { product: { columns: { sku: true } } } } },
}));

// 6. Join with aggregate
show('join + group by', await db.select({ customer: customers.fullName, orders: sql<number>`count(distinct ${orders.id})::int`,
  total: sql<string>`coalesce(sum(${orderItems.quantity} * ${orderItems.unitPrice}), 0)::text` })
  .from(customers).leftJoin(orders, eq(orders.customerId, customers.id)).leftJoin(orderItems, eq(orderItems.orderId, orders.id))
  .groupBy(customers.id).orderBy(customers.id));

// 7. Errors
try { await db.insert(products).values({ sku: 'KB-001', name: 'Dup', price: '1' }); }
catch (e: any) { show('duplicate', { name: e.constructor.name, message: e.message.split('\n')[0], causeName: e.cause?.constructor.name, code: e.cause?.code, constraint: e.cause?.constraint }); }

// 8. sql`` is parameterized; sql.raw is not
const q = "x' OR '1'='1";
const safe = await db.select({ sku: products.sku }).from(products).where(sql`${products.name} = ${q}`);
const unsafe = await db.select({ sku: products.sku }).from(products).where(sql.raw(`name = '${q}'`));
show('sql vs sql.raw', { safe: safe.length, unsafe: unsafe.length });
await pool.end();
