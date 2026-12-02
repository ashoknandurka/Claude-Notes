// file: snippets/express-app.mjs   An Express 5 skeleton: validation, async errors, 404, error handler.
import express from 'express';
import { z } from 'zod';

class HttpError extends Error {
  constructor(status, code, message) { super(message); this.status = status; this.code = code; }
}

const createProduct = z.object({ name: z.string().min(1), priceCents: z.number().int().positive() });
const validate = (schema) => (req, res, next) => { req.body = schema.parse(req.body); next(); };

export function createApp() {
  const app = express();
  app.disable('x-powered-by');
  app.use(express.json({ limit: '100kb' }));

  const products = new Map();
  app.get('/health', (req, res) => res.json({ status: 'ok' }));
  app.post('/products', validate(createProduct), (req, res) => {
    const product = { id: String(products.size + 1), ...req.body };
    products.set(product.id, product);
    res.status(201).location(`/products/${product.id}`).json(product);
  });
  // Express 5: a rejected promise from an async handler goes to the error handler. No try/catch needed.
  app.get('/products/:id', async (req, res) => {
    const product = products.get(req.params.id);
    if (!product) throw new HttpError(404, 'not_found', 'Product not found');
    res.json(product);
  });

  app.use((req, res) => res.status(404).json({ error: 'not_found' }));
  // Four parameters: Express recognizes an error handler by its length.
  // eslint-disable-next-line no-unused-vars
  app.use((err, req, res, next) => {
    if (err instanceof z.ZodError) return res.status(400).json({ error: 'invalid_request', issues: err.issues });
    if (err.type === 'entity.parse.failed') return res.status(400).json({ error: 'invalid_json' });
    if (err instanceof HttpError) return res.status(err.status).json({ error: err.code, message: err.message });
    console.error(err);
    res.status(500).json({ error: 'internal' });
  });
  return app;
}
