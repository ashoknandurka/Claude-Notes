// file: bad/compile-errors.ts
// Each of these runs under Node's type stripping, and fails at run time or silently misbehaves. tsc catches them.
import type { PaymentResult, Product } from '../src/domain.ts';

export function firstTag(product: Product): string {
  return product.tags[0].toUpperCase();                   // tags may be absent, and [0] may be undefined
}

export function label(result: PaymentResult): string {
  switch (result.status) {
    case 'succeeded': return 'paid';
    case 'declined': return 'declined';
  }                                                       // 'pending' is not handled
}

export function port(): number {
  return process.env.PORT;                                // string | undefined, not number
}

export async function handle(fn: () => Promise<void>) {
  try {
    await fn();
  } catch (err) {
    console.log(err.message);                             // err is unknown: it may not be an Error
  }
}

export const total = (items: { price: number; qty: number }[]) => items.reduce((sum, i) => sum + i.price * i.quantity, 0);
