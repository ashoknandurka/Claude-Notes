// Idempotent seed: INSERT ... ON CONFLICT DO UPDATE by natural key.
import { sql } from 'drizzle-orm';
import { db, pool } from './db.js';
import { customers, products } from './schema.js';

await db.insert(customers).values([
  { email: 'asha@example.com', fullName: 'Asha Rao' },
  { email: 'ben@example.com', fullName: 'Ben Carter' },
]).onConflictDoUpdate({ target: customers.email, set: { fullName: sql`excluded.full_name` } });

await db.insert(products).values([
  { sku: 'KB-001', name: 'Mechanical Keyboard', price: '89.99', stock: 25, tags: ['keyboards', 'bestseller'] },
  { sku: 'MS-002', name: 'Wireless Mouse', price: '24.50', stock: 120, tags: ['mice'] },
  { sku: 'MN-003', name: '27-inch Monitor', price: '279.00', stock: 2, tags: ['monitors'] },
  { sku: 'DK-004', name: 'Standing Desk', price: '449.00', stock: 5, tags: ['furniture'] },
  { sku: 'CB-005', name: 'USB-C Cable', price: '9.99', stock: 500, tags: ['cables'] },
]).onConflictDoUpdate({ target: products.sku, set: { name: sql`excluded.name`, price: sql`excluded.price` } });

const [{ c }] = await db.select({ c: sql<number>`count(*)::int` }).from(products);
console.log('seeded products:', c);
await pool.end();
