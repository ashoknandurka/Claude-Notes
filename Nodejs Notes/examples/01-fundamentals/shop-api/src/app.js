// file: src/app.js
import http from 'node:http';
import { HttpError, notFound } from '#shared/errors';
import { sendJson } from '#shared/http';
import { createProductsRepository } from './products/products.repository.js';
import { createProductsRoutes } from './products/products.routes.js';
import { createProductsService } from './products/products.service.js';

export function createApp({ repository = createProductsRepository(), log = console.error } = {}) {
  const routes = createProductsRoutes(createProductsService(repository));

  return http.createServer(async (req, res) => {
    try {
      const path = req.url.split('?', 1)[0];
      for (const route of routes) {
        const match = route.method === req.method && route.pattern.exec(path);
        if (match) return await route.handler(req, res, match.slice(1));
      }
      throw notFound(`No route for ${req.method} ${path}`);
    } catch (err) {
      const known = err instanceof HttpError;
      if (!known) log(err);
      if (res.headersSent) return res.destroy();
      sendJson(res, known ? err.status : 500, {
        error: known ? err.code : 'INTERNAL',
        message: known ? err.message : 'Something went wrong',
      });
    }
  });
}
