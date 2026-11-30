import { createHmac, timingSafeEqual } from 'node:crypto';
import express from 'express';
import { z } from 'zod';
import * as catalog from './catalog.js';
import { config, pool } from './db.js';
import { HttpError, toHttpError } from './errors.js';
import * as orders from './orders.js';

export const app = express();
const Id = z.coerce.number().int().positive().max(Number.MAX_SAFE_INTEGER);
const Limit = z.coerce.number().int().min(1).max(100).default(20);

// LAB ONLY: trusts a header. Replace with verified sessions or JWTs before exposing this API.
const customer = (req: express.Request) => {
  const r = Id.safeParse(req.get('x-customer-id'));
  if (!r.success) throw new HttpError(401, 'Not logged in.');
  return r.data;
};

// The signature covers the raw bytes, so this route must come before express.json().
app.post('/webhooks/payments', express.raw({ type: 'application/json', limit: '50kb' }), async (req, res) => {
  const raw = Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0);
  const expected = createHmac('sha256', config.WEBHOOK_SECRET).update(raw).digest();
  const given = Buffer.from(req.get('x-signature') ?? '', 'hex');
  if (given.length !== expected.length || !timingSafeEqual(given, expected)) throw new HttpError(401, 'Bad signature.');
  let json: unknown;
  try { json = JSON.parse(raw.toString('utf8')); } catch { throw new HttpError(400, 'Invalid request body.'); }
  const e = z.object({ eventId: z.string().min(1).max(200), orderId: Id, amount: z.string().regex(/^\d{1,10}(\.\d{1,2})?$/).refine((a) => /[1-9]/.test(a), 'Must be positive') }).parse(json);
  res.json({ result: await orders.recordPayment(e) });
});

app.use(express.json({ limit: '50kb' }));

app.get('/health', async (_q, res) => { await pool.query('SELECT 1'); res.json({ status: 'ok' }); });
app.get('/products', async (req, res) => {
  res.json(await catalog.listProducts(z.object({
    q: z.string().trim().min(1).max(100).optional(), category: z.string().max(100).optional(), before: Id.optional(), limit: Limit,
  }).parse(req.query)));
});
app.get('/products/:id', async (req, res) => { res.json(await catalog.getProduct(Id.parse(req.params.id))); });
app.put('/products/:id/review', async (req, res) => {
  const b = z.object({ rating: z.number().int().min(1).max(5), body: z.string().max(2000).default('') }).parse(req.body);
  await catalog.review(Id.parse(req.params.id), customer(req), b.rating, b.body);
  res.status(204).end();
});

app.get('/cart', async (req, res) => {
  res.json((await pool.query(
    `SELECT v.id AS "variantId", v.sku, v.price, ci.quantity, (v.price * ci.quantity)::text AS "lineTotal"
     FROM cart_items ci JOIN variants v ON v.id = ci.variant_id WHERE ci.customer_id = $1 ORDER BY v.id`, [customer(req)])).rows);
});
app.put('/cart/:variantId', async (req, res) => {
  const { quantity } = z.object({ quantity: z.number().int().min(0).max(100) }).parse(req.body);
  const key = [customer(req), Id.parse(req.params.variantId)];
  if (quantity === 0) await pool.query('DELETE FROM cart_items WHERE customer_id = $1 AND variant_id = $2', key);
  else await pool.query(
    `INSERT INTO cart_items (customer_id, variant_id, quantity) VALUES ($1, $2, $3)
     ON CONFLICT (customer_id, variant_id) DO UPDATE SET quantity = EXCLUDED.quantity`, [...key, quantity]);
  res.status(204).end();
});

app.post('/checkout', async (req, res) => {
  const key = z.string().min(8).max(100).safeParse(req.get('idempotency-key'));
  if (!key.success) throw new HttpError(400, 'Idempotency-Key header (8-100 characters) is required.');
  const b = z.object({ addressId: Id, coupon: z.string().trim().toUpperCase().max(50).optional() }).parse(req.body);
  const r = await orders.checkout(customer(req), key.data, b);
  res.status(r.created ? 201 : 200).json(r.order);
});
app.get('/orders', async (req, res) => {
  const q = z.object({ before: Id.optional(), limit: Limit }).parse(req.query);
  res.json(await orders.listOrders(customer(req), q.before, q.limit));
});
app.get('/orders/:id', async (req, res) => { res.json(await orders.getOrder(Id.parse(req.params.id), customer(req))); });
app.post('/orders/:id/cancel', async (req, res) => { res.json(await orders.cancel(Id.parse(req.params.id), customer(req))); });

app.use((e: unknown, _q: express.Request, res: express.Response, _n: express.NextFunction) => {
  const h = toHttpError(e);
  if (h.status >= 500) console.error(e);
  res.status(h.status).json({ error: h.message, details: h.details });
});
