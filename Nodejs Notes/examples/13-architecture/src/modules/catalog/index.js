// file: src/modules/catalog/index.js
// The catalog module's public API. Other modules import this file only, never the files behind it.
import { DomainError } from '../../shared/errors.js';

export { createMemoryProductRepository, createSqliteProductRepository } from './catalog.repository.js';

export function createCatalog({ products }) {
  return {
    async getProducts(ids) {
      const found = await products.findByIds([...new Set(ids)]);
      const missing = ids.filter((id) => !found.some((p) => p.id === id));
      if (missing.length) throw new DomainError('product_not_found', `Unknown product: ${missing.join(', ')}`, { missing });
      return new Map(found.map((p) => [p.id, p]));
    },
    // Must run inside a transaction: if one line fails, the earlier lines' stock is rolled back with it.
    async reserve(lines) {
      for (const { productId, quantity } of lines) {
        if (!(await products.decrementStock(productId, quantity))) {
          throw new DomainError('out_of_stock', `Not enough stock for ${productId}`, { productId });
        }
      }
    },
    async release(lines) {
      for (const { productId, quantity } of lines) await products.incrementStock(productId, quantity);
    },
    addProduct: (p) => products.add(p),
  };
}
