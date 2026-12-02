// Reaches into another module's internals instead of its index.js.
import { createSqliteProductRepository } from '../catalog/catalog.repository.js';
import { createCatalog } from '../catalog/index.js';
export { createSqliteProductRepository, createCatalog };
