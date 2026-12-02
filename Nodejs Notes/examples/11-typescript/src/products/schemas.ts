// file: src/products/schemas.ts
import { z } from 'zod';
import { CATEGORIES, type Cents, type ProductId } from '../domain.ts';

// One source of truth: the schema validates at run time, and the type is inferred from it.
export const productIdParams = z.object({ id: z.uuid().transform((s) => s as ProductId) });

export const createProductBody = z.strictObject({
  name: z.string().trim().min(1).max(120),
  price: z.number().int().min(0).transform((n) => n as Cents),
  category: z.enum(CATEGORIES),
  tags: z.array(z.string().max(30)).max(10).optional(),
});

export const listProductsQuery = z.object({
  category: z.enum(CATEGORIES).optional(),
  limit: z.string().regex(/^\d+$/).transform(Number).pipe(z.number().min(1).max(100)).default(20),
});

export type CreateProductInput = z.infer<typeof createProductBody>;   // { name: string; price: Cents; ... }
export type ListProductsQuery = z.infer<typeof listProductsQuery>;
