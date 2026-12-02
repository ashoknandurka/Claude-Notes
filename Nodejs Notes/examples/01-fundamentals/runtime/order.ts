// file: runtime/order.ts
interface OrderLine { sku: string; qty: number; priceInCents: number }

const total = (lines: OrderLine[]): number =>
  lines.reduce((sum, l) => sum + l.qty * l.priceInCents, 0);

console.log(total([{ sku: 'KB-1', qty: 2, priceInCents: 4999 }]));
