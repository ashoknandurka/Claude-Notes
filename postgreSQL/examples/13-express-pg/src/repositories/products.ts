// Data access for products. Every value is passed as a parameter ($1, $2, ...);
// identifiers (sort columns, updatable columns) come only from fixed whitelists.
import { pipeline } from 'node:stream/promises';
import type { Writable } from 'node:stream';
import { to as copyTo } from 'pg-copy-streams';
import { pool, query } from '../db.js';
import { HttpError } from '../errors.js';

export interface Product {
  id: number;
  sku: string;
  name: string;
  price: string;          // numeric arrives as a string: exact, no float rounding
  stock: number;
  tags: string[];
  createdAt: Date;
  updatedAt: Date;
}

// Map snake_case columns to camelCase keys once, in SQL.
const COLUMNS = `id, sku, name, price, stock, tags, created_at AS "createdAt", updated_at AS "updatedAt"`;

// Whitelisted sort orders: [ORDER BY clause, cursor column, comparison for "after the cursor"]
const SORTS = {
  newest:     { orderBy: 'created_at DESC, id DESC', key: 'created_at', op: '<' },
  price_asc:  { orderBy: 'price ASC, id ASC',        key: 'price',      op: '>' },
  price_desc: { orderBy: 'price DESC, id DESC',      key: 'price',      op: '<' },
} as const;
type Sort = keyof typeof SORTS;

const encodeCursor = (value: unknown, id: number) =>
  Buffer.from(JSON.stringify([value, id])).toString('base64url');

function decodeCursor(cursor: string): [string, number] {
  try {
    const [value, id] = JSON.parse(Buffer.from(cursor, 'base64url').toString('utf8'));
    if (typeof id !== 'number') throw new Error('bad cursor');
    return [String(value), id];
  } catch {
    throw new HttpError(400, 'Invalid cursor.');
  }
}

/** Escape LIKE wildcards in user input (chapter 2.4). */
const likeContains = (s: string) => '%' + s.replace(/[\\%_]/g, (c) => '\\' + c) + '%';

export async function listProducts(opts: { limit: number; cursor?: string; q?: string; sort: Sort }) {
  const sort = SORTS[opts.sort];
  const where: string[] = [];
  const params: unknown[] = [];

  if (opts.q) {
    params.push(likeContains(opts.q));
    where.push(`name ILIKE $${params.length}`);
  }
  if (opts.cursor) {
    const [value, id] = decodeCursor(opts.cursor);
    params.push(value, id);
    // Row comparison = keyset pagination (chapter 2.8). For ASC sorts the operator is '>'.
    where.push(`(${sort.key}, id) ${sort.op} ($${params.length - 1}, $${params.length})`);
  }
  params.push(opts.limit + 1);            // fetch one extra row to know if there is a next page

  const sql = `
    SELECT ${COLUMNS} FROM products
    ${where.length ? 'WHERE ' + where.join(' AND ') : ''}
    ORDER BY ${sort.orderBy}
    LIMIT $${params.length}`;

  const { rows } = await query<Product>(sql, params);
  const hasMore = rows.length > opts.limit;
  const items = hasMore ? rows.slice(0, opts.limit) : rows;
  const last = items.at(-1);
  const nextCursor = hasMore && last
    ? encodeCursor(sort.key === 'created_at' ? last.createdAt.toISOString() : last.price, last.id)
    : null;
  return { items, nextCursor };
}

export async function getProduct(id: number): Promise<Product> {
  const { rows } = await query<Product>(`SELECT ${COLUMNS} FROM products WHERE id = $1`, [id]);
  if (!rows[0]) throw new HttpError(404, 'Product not found.');
  return rows[0];
}

export async function createProduct(input: { sku: string; name: string; price: string; stock: number; tags: string[] }) {
  const { rows } = await query<Product>(
    `INSERT INTO products (sku, name, price, stock, tags)
     VALUES ($1, $2, $3, $4, $5)
     RETURNING ${COLUMNS}`,
    [input.sku, input.name, input.price, input.stock, input.tags],   // JS array -> text[] (chapter 10.18)
  );
  return rows[0];
}

// Only these fields may be updated, and only through these column names.
const UPDATABLE = { sku: 'sku', name: 'name', price: 'price', stock: 'stock', tags: 'tags' } as const;

export async function updateProduct(id: number, patch: Partial<Record<keyof typeof UPDATABLE, unknown>>) {
  const sets: string[] = [];
  const params: unknown[] = [];
  for (const [field, column] of Object.entries(UPDATABLE)) {
    const value = patch[field as keyof typeof UPDATABLE];
    if (value !== undefined) {
      params.push(value);
      sets.push(`${column} = $${params.length}`);
    }
  }
  params.push(id);
  const { rows } = await query<Product>(
    `UPDATE products SET ${sets.join(', ')} WHERE id = $${params.length} RETURNING ${COLUMNS}`,
    params,
  );
  if (!rows[0]) throw new HttpError(404, 'Product not found.');
  return rows[0];
}

export async function deleteProduct(id: number): Promise<void> {
  const { rowCount } = await query('DELETE FROM products WHERE id = $1', [id]);
  if (rowCount === 0) throw new HttpError(404, 'Product not found.');
}

/** Stream all products as CSV straight from PostgreSQL (COPY), without loading them into memory. */
export async function exportProductsCsv(out: Writable): Promise<void> {
  const client = await pool.connect();
  try {
    const source = client.query(copyTo(
      `COPY (SELECT sku, name, price, stock FROM products ORDER BY id) TO STDOUT WITH (FORMAT csv, HEADER)`,
    ));
    await pipeline(source, out);
  } finally {
    client.release();
  }
}
