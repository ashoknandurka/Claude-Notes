// file: src/products/repository.ts
import { randomUUID } from 'node:crypto';
import type { Category, Product, ProductId } from '../domain.ts';
import type { CreateProductInput } from './schemas.ts';

// The interface the service depends on. A PostgreSQL version implements the same interface (chapter 7).
export interface ProductRepository {
  insert(input: CreateProductInput): Promise<Product>;
  findById(id: ProductId): Promise<Product | null>;
  // `| undefined` because Zod's .optional() produces it, and exactOptionalPropertyTypes keeps the two apart.
  list(filter: { category?: Category | undefined; limit: number }): Promise<Product[]>;
}

export function createMemoryProductRepository(): ProductRepository {
  const rows = new Map<ProductId, Product>();
  return {
    async insert(input) {
      const product: Product = { id: randomUUID() as ProductId, ...withoutUndefined(input) };
      rows.set(product.id, product);
      return structuredClone(product);
    },
    async findById(id) {
      const row = rows.get(id);                    // Product | undefined: the compiler makes us handle both
      return row ? structuredClone(row) : null;
    },
    async list({ category, limit }) {
      return [...rows.values()].filter((p) => !category || p.category === category).slice(0, limit).map((p) => structuredClone(p));
    },
  };
}

// With exactOptionalPropertyTypes, { tags: undefined } is not a valid Product: drop undefined keys.
function withoutUndefined<T extends object>(value: T): { [K in keyof T]: Exclude<T[K], undefined> } {
  return Object.fromEntries(Object.entries(value).filter(([, v]) => v !== undefined)) as { [K in keyof T]: Exclude<T[K], undefined> };
}
