// file: src/modules/products/products.service.js
import { conflict, notFound, validationError } from '#lib/errors';
import { decodeCursor, encodeCursor } from '#lib/cursor';
import { SORT_FIELDS } from './products.schemas.js';

export function createProductsService(repository) {
  async function get(id) {
    const product = await repository.findById(id);
    if (!product) throw notFound(`Product ${id}`);
    return product;
  }

  return {
    get,

    async list({ limit, cursor, sort, ...filters }) {
      const direction = sort.startsWith('-') ? -1 : 1;
      const sortField = SORT_FIELDS[sort.replace(/^-/, '')];
      let after;
      if (cursor) {
        const decoded = decodeCursor(cursor);
        // A cursor only makes sense with the same sort it was created with.
        if (!decoded || decoded.sort !== sort) {
          throw validationError([{ in: 'query', path: 'cursor', message: 'Invalid cursor' }]);
        }
        after = decoded;
      }
      const rows = await repository.list({ filters, sortField, direction, after, limit: limit + 1 });
      const hasMore = rows.length > limit;                 // fetched one extra to know if there is a next page
      const data = rows.slice(0, limit);
      const last = data.at(-1);
      return {
        data,
        nextCursor: hasMore ? encodeCursor({ sort, value: last[sortField], id: last.id }) : null,
      };
    },

    async create(input) {
      if (await repository.findByName(input.name)) throw conflict(`A product named "${input.name}" already exists`);
      return repository.insert(input);
    },

    async update(id, changes) {
      await get(id);
      if (changes.name) {
        const other = await repository.findByName(changes.name);
        if (other && other.id !== id) throw conflict(`A product named "${changes.name}" already exists`);
      }
      return repository.update(id, changes);
    },

    async remove(id) {
      if (!(await repository.remove(id))) throw notFound(`Product ${id}`);
    },
  };
}
