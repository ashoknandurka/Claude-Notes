// Idempotent seed: running it twice leaves the same data (upsert by natural key).
import { prisma } from '../src/db.js';

const customers = [
  { email: 'asha@example.com', fullName: 'Asha Rao' },
  { email: 'ben@example.com', fullName: 'Ben Carter' },
];

const products = [
  { sku: 'KB-001', name: 'Mechanical Keyboard', price: '89.99', stock: 25, tags: ['keyboards', 'bestseller'] },
  { sku: 'MS-002', name: 'Wireless Mouse', price: '24.50', stock: 120, tags: ['mice'] },
  { sku: 'MN-003', name: '27-inch Monitor', price: '279.00', stock: 2, tags: ['monitors'] },
  { sku: 'DK-004', name: 'Standing Desk', price: '449.00', stock: 5, tags: ['furniture'] },
  { sku: 'CB-005', name: 'USB-C Cable', price: '9.99', stock: 500, tags: ['cables'] },
];

for (const c of customers) {
  await prisma.customer.upsert({ where: { email: c.email }, create: c, update: { fullName: c.fullName } });
}
for (const p of products) {
  await prisma.product.upsert({ where: { sku: p.sku }, create: p, update: { name: p.name, price: p.price } });
}

console.log('seeded', await prisma.customer.count(), 'customers,', await prisma.product.count(), 'products');
await prisma.$disconnect();
