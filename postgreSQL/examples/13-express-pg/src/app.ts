// Express 5 application: routes stay thin; validation, data access and error mapping live elsewhere.
import express from 'express';
import { pool } from './db.js';
import { toHttpError } from './errors.js';
import { IdParam, ListQuery, OrderCreate, ProductCreate, ProductUpdate } from './validation.js';
import * as products from './repositories/products.js';
import * as orders from './repositories/orders.js';

export const app = express();
app.use(express.json({ limit: '100kb' }));

// Readiness check: can we get a connection and run a query?
app.get('/health', async (_req, res) => {
  await pool.query('SELECT 1');
  res.json({ status: 'ok', pool: { total: pool.totalCount, idle: pool.idleCount, waiting: pool.waitingCount } });
});

app.get('/products', async (req, res) => {
  res.json(await products.listProducts(ListQuery.parse(req.query)));
});

app.get('/products/export.csv', async (_req, res) => {
  res.type('text/csv');
  await products.exportProductsCsv(res);
});

app.get('/products/:id', async (req, res) => {
  res.json(await products.getProduct(IdParam.parse(req.params.id)));
});

app.post('/products', async (req, res) => {
  res.status(201).json(await products.createProduct(ProductCreate.parse(req.body)));
});

app.patch('/products/:id', async (req, res) => {
  res.json(await products.updateProduct(IdParam.parse(req.params.id), ProductUpdate.parse(req.body)));
});

app.delete('/products/:id', async (req, res) => {
  await products.deleteProduct(IdParam.parse(req.params.id));
  res.status(204).end();
});

app.post('/orders', async (req, res) => {
  res.status(201).json(await orders.placeOrder(OrderCreate.parse(req.body)));
});

app.get('/orders/:id', async (req, res) => {
  res.json(await orders.getOrder(IdParam.parse(req.params.id)));
});

// Express 5 forwards rejected promises from async handlers here (Express 4 needed a wrapper).
app.use((err: unknown, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
  const httpErr = toHttpError(err);
  if (httpErr.status >= 500) console.error(err);               // log the real error, never send it
  res.status(httpErr.status).json({ error: httpErr.message, details: httpErr.details });
});
