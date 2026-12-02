// file: src/products/products.routes.js
import { readJson, sendJson } from '#shared/http';

export function createProductsRoutes(service) {
  return [
    {
      method: 'GET',
      pattern: /^\/products$/,
      handler: async (_req, res) => sendJson(res, 200, await service.list()),
    },
    {
      method: 'GET',
      pattern: /^\/products\/(\d+)$/,
      handler: async (_req, res, [id]) => sendJson(res, 200, await service.get(Number(id))),
    },
    {
      method: 'POST',
      pattern: /^\/products$/,
      handler: async (req, res) => sendJson(res, 201, await service.create(await readJson(req))),
    },
  ];
}
