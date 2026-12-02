// file: src/domain.ts
// Domain types. Most are erased at run time; they exist only to let the compiler check the code.

// Branded types: a number that is specifically an amount of money in cents, not just any number.
declare const brand: unique symbol;
export type Brand<T, B extends string> = T & { readonly [brand]: B };
export type Cents = Brand<number, 'Cents'>;
export type ProductId = Brand<string, 'ProductId'>;

export const cents = (value: number): Cents => {
  if (!Number.isSafeInteger(value) || value < 0) throw new RangeError(`Invalid amount: ${value}`);
  return value as Cents;
};

export interface Product {
  readonly id: ProductId;
  name: string;
  price: Cents;
  category: Category;
  tags?: string[];                           // optional: may be absent (but never `undefined`, see exactOptionalPropertyTypes)
}

// A union of literal types instead of an enum: erasable, and works as a value list too.
export const CATEGORIES = ['books', 'games', 'music', 'electronics'] as const;
export type Category = (typeof CATEGORIES)[number];

// A discriminated union: the `status` field tells TypeScript which other fields exist.
export type PaymentResult =
  | { status: 'succeeded'; paymentId: string; amount: Cents }
  | { status: 'declined'; reason: 'insufficient_funds' | 'card_expired' | 'fraud_suspected' }
  | { status: 'pending'; checkAgainAt: Date };

export function describePayment(result: PaymentResult): string {
  switch (result.status) {
    case 'succeeded': return `paid ${result.amount} cents (${result.paymentId})`;
    case 'declined': return `declined: ${result.reason}`;
    case 'pending': return `pending until ${result.checkAgainAt.toISOString()}`;
    default: return assertNever(result);       // compile error here if a new status is added and not handled
  }
}

export function assertNever(value: never): never {
  throw new Error(`Unhandled case: ${JSON.stringify(value)}`);
}
