// file: src/modules/products/products.schemas.js
import { z } from 'zod';
import { wholeNumber } from '#lib/schemas';

export const CATEGORIES = ['books', 'games', 'music', 'electronics'];
// Public sort names mapped to stored fields. Clients never name internal fields directly.
export const SORT_FIELDS = { createdAt: 'createdAt', price: 'priceInCents', name: 'name' };

const name = z.string().trim().min(1).max(120);
const priceInCents = z.number().int().min(0).max(100_000_000);

export const productIdParams = z.object({ id: wholeNumber().pipe(z.number().positive()) });

export const createProductBody = z.strictObject({        // unknown fields are an error
  name,
  priceInCents,
  category: z.enum(CATEGORIES),
  stock: z.number().int().min(0).default(0),
});

// PATCH: every field optional, and NO defaults. A default here would overwrite
// stored values with the default whenever the field is omitted.
export const updateProductBody = z
  .strictObject({ name, priceInCents, category: z.enum(CATEGORIES), stock: z.number().int().min(0) })
  .partial()
  .refine((v) => Object.keys(v).length > 0, { message: 'Send at least one field' });

// Query strings are always strings: parse them strictly, and give every number a range.
export const listProductsQuery = z.object({
  limit: wholeNumber().pipe(z.number().min(1).max(100)).default(20),
  cursor: z.string().max(200).optional(),
  category: z.enum(CATEGORIES).optional(),
  minPrice: wholeNumber().optional(),
  maxPrice: wholeNumber().optional(),
  q: z.string().trim().min(1).max(100).optional(),
  sort: z.string().regex(/^-?\w+$/).default('-createdAt')
    .refine((s) => Object.hasOwn(SORT_FIELDS, s.replace(/^-/, '')), { message: `Sort by one of: ${Object.keys(SORT_FIELDS).join(', ')}` }),
}).refine((q) => q.minPrice === undefined || q.maxPrice === undefined || q.minPrice <= q.maxPrice, {
  message: 'minPrice must not be greater than maxPrice', path: ['minPrice'],
});
