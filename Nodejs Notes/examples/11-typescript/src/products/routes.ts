// file: src/products/routes.ts
import { Router } from 'express';
import { NotFoundError, AppError } from '../errors.ts';
import { route } from '../http/typed-route.ts';
import type { ProductRepository } from './repository.ts';
import { createProductBody, listProductsQuery, productIdParams } from './schemas.ts';

export function createProductRoutes(products: ProductRepository): Router {
  const router = Router();

  router.get('/', route({ query: listProductsQuery }, async ({ query }) => {
    // query is { category?: Category; limit: number }: limit is already a number here
    return { body: { data: await products.list(query) } };
  }));

  router.get('/:id', route({ params: productIdParams }, async ({ params }) => {
    const product = await products.findById(params.id);
    if (!product) throw new NotFoundError('Product');
    return { body: { data: product } };
  }));

  router.post('/', route({ body: createProductBody }, async ({ body }, req) => {
    if (req.user?.role !== 'admin') throw new AppError(403, 'FORBIDDEN', 'Only admins can create products');
    return { status: 201, body: { data: await products.insert(body) } };
  }));

  return router;
}
