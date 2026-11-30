import { prisma } from './db.js';
const reset = () => prisma.product.update({ where: { sku: 'MN-003' }, data: { stock: 2 } });
const stock = async () => (await prisma.product.findUniqueOrThrow({ where: { sku: 'MN-003' } })).stock;

// ❌ Read, check in JavaScript, write back the computed value
async function buyNaive() {
  return prisma.$transaction(async (tx) => {
    const p = await tx.product.findUniqueOrThrow({ where: { sku: 'MN-003' } });
    if (p.stock < 1) throw new Error('out of stock');
    await tx.product.update({ where: { id: p.id }, data: { stock: p.stock - 1 } });
  });
}

// ✅ Check and write in ONE statement: UPDATE ... WHERE stock >= 1
async function buyAtomic() {
  return prisma.$transaction(async (tx) => {
    const { count } = await tx.product.updateMany({
      where: { sku: 'MN-003', stock: { gte: 1 } },
      data: { stock: { decrement: 1 } },
    });
    if (count === 0) throw new Error('out of stock');
    // ... create the order and its items with tx here ...
  });
}

for (const [label, fn] of [['naive', buyNaive], ['atomic', buyAtomic]] as const) {
  await reset();
  const results = await Promise.allSettled(Array.from({ length: 6 }, () => fn()));
  const ok = results.filter((r) => r.status === 'fulfilled').length;
  console.log(`${label.padEnd(6)}: ${ok} sales succeeded, ${6 - ok} refused, stock now ${await stock()}`);
}
await prisma.$disconnect();
