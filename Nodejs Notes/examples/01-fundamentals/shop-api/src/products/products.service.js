// file: src/products/products.service.js
import { badRequest, notFound } from '#shared/errors';

export function createProductsService(repository) {
  return {
    list: () => repository.findAll(),

    async get(id) {
      const product = await repository.findById(id);
      if (!product) throw notFound(`Product ${id} does not exist`);
      return product;
    },

    async create(input) {
      const { name, priceInCents } = input ?? {};
      if (typeof name !== 'string' || name.trim() === '') {
        throw badRequest('name is required');
      }
      if (!Number.isInteger(priceInCents) || priceInCents < 0) {
        throw badRequest('priceInCents must be a non-negative integer');
      }
      return repository.insert({ name: name.trim(), priceInCents });
    },
  };
}
