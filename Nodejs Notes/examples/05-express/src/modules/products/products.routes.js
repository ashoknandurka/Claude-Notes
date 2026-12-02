// file: src/modules/products/products.routes.js
import { Router } from 'express';
import { validate } from '#middleware/validate';
import {
  createProductBody, listProductsQuery, productIdParams, updateProductBody,
} from './products.schemas.js';

// v1 representation: the stored shape.
export function createProductsRouter(service) {
  const router = Router();

  router.get('/', validate({ query: listProductsQuery }), async (req, res) => {
    const { data, nextCursor } = await service.list(req.valid.query);
    res.json({ data, page: { nextCursor, limit: req.valid.query.limit } });
  });

  router.get('/:id', validate({ params: productIdParams }), async (req, res) => {
    res.json({ data: await service.get(req.valid.params.id) });
  });

  router.post('/', validate({ body: createProductBody }), async (req, res) => {
    const product = await service.create(req.valid.body);
    res.status(201).location(`${req.baseUrl}/${product.id}`).json({ data: product });
  });

  router.patch('/:id', validate({ params: productIdParams, body: updateProductBody }), async (req, res) => {
    res.json({ data: await service.update(req.valid.params.id, req.valid.body) });
  });

  router.delete('/:id', validate({ params: productIdParams }), async (req, res) => {
    await service.remove(req.valid.params.id);
    res.status(204).end();
  });

  return router;
}

// v2 changed the representation of price. Same service, different shape.
export function createProductsRouterV2(service) {
  const router = Router();
  const toV2 = ({ priceInCents, ...rest }) => ({ ...rest, price: { amount: priceInCents, currency: 'INR', scale: 2 } });

  router.get('/:id', validate({ params: productIdParams }), async (req, res) => {
    res.json({ data: toV2(await service.get(req.valid.params.id)) });
  });
  return router;
}
