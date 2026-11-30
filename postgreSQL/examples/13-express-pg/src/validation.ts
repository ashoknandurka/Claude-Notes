// Request validation with Zod: friendly errors before the database sees the data.
import { z } from 'zod';

const money = z
  .union([z.string(), z.number()])
  .transform((v) => String(v))
  .refine((v) => /^\d+(\.\d{1,2})?$/.test(v), 'Must be a non-negative amount with at most 2 decimals');

// Field rules WITHOUT defaults, shared by create and update.
const ProductFields = z.object({
  sku: z.string().trim().min(1).max(40),
  name: z.string().trim().min(1).max(200),
  price: money,
  stock: z.number().int().nonnegative(),
  tags: z.array(z.string().trim().min(1)).max(20),
});

// Create: defaults for optional fields.
export const ProductCreate = ProductFields.extend({
  stock: ProductFields.shape.stock.default(0),
  tags: ProductFields.shape.tags.default([]),
});

// Update (PATCH): every field optional and NO defaults. Using ProductCreate.partial() here
// would keep the defaults and silently reset stock and tags on every PATCH.
export const ProductUpdate = ProductFields.partial().refine((v) => Object.keys(v).length > 0, 'Nothing to update');

export const ListQuery = z.object({
  limit: z.coerce.number().int().min(1).max(100).default(20),
  cursor: z.string().optional(),
  q: z.string().trim().max(100).optional(),
  sort: z.enum(['newest', 'price_asc', 'price_desc']).default('newest'),
});

export const OrderCreate = z.object({
  customerId: z.number().int().positive(),
  items: z
    .array(z.object({ productId: z.number().int().positive(), quantity: z.number().int().positive().max(100) }))
    .min(1)
    .max(50),
});

export const IdParam = z.coerce.number().int().positive();
