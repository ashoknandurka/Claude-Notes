// file: test/types.check.ts
// Compile-time tests: `tsc --noEmit` fails if any line marked @ts-expect-error is NOT an error.
// They check that the types reject what they should. They never run.
import type { Cents, PaymentResult, Product, ProductId } from '../src/domain.ts';
import { cents } from '../src/domain.ts';
import type { CreateProductInput } from '../src/products/schemas.ts';
import { route } from '../src/http/typed-route.ts';
import { productIdParams } from '../src/products/schemas.ts';

declare const id: ProductId;
declare const price: Cents;

// @ts-expect-error a plain number is not Cents: it must go through cents() or a schema
export const p1: Cents = 4999;
export const p2: Cents = cents(4999);

// @ts-expect-error a plain string is not a ProductId
export const i1: ProductId = 'abc';

// @ts-expect-error exactOptionalPropertyTypes: an optional property cannot be set to undefined
export const prod: Product = { id, name: 'x', price, category: 'books', tags: undefined };

// @ts-expect-error 'toys' is not a Category
export const input: CreateProductInput = { name: 'x', price, category: 'toys' };

export function amountOf(r: PaymentResult): Cents | undefined {
  // @ts-expect-error amount exists only after checking status === 'succeeded'
  const a = r.amount;
  void a;
  return r.status === 'succeeded' ? r.amount : undefined;
}

// The handler's input is inferred from the schemas: params.id is a ProductId.
export const good = route({ params: productIdParams }, async ({ params }) => {
  const typedId: ProductId = params.id;
  return { body: { data: typedId } };
});

// The response body must match ApiResponse<T>. (TypeScript reports this on the route() call, not on the return line.)
// @ts-expect-error body must be { data: T }, not a bare value
export const bad = route({ params: productIdParams }, async ({ params }) => ({ body: params.id }));
