// file: src/modules/products/products.repository.js
// In-memory data with the same interface a database repository would have (chapter 7).
export function createProductsRepository({ now = () => new Date() } = {}) {
  const rows = new Map();
  let nextId = 1;

  const compare = (field, direction) => (a, b) => {
    const x = a[field], y = b[field];
    const byField = x < y ? -1 : x > y ? 1 : 0;
    return (byField || a.id - b.id) * direction;            // id breaks ties: a stable, total order
  };

  return {
    async insert(data) {
      const row = { id: nextId++, ...data, createdAt: now().toISOString() };
      rows.set(row.id, row);
      return { ...row };
    },
    async findById(id) {
      const row = rows.get(id);
      return row ? { ...row } : null;                         // copies: callers cannot change stored rows
    },
    async findByName(name) {
      const lower = name.toLowerCase();
      return [...rows.values()].find((r) => r.name.toLowerCase() === lower) ?? null;
    },
    async update(id, changes) {
      const row = rows.get(id);
      if (!row) return null;
      Object.assign(row, changes);
      return { ...row };
    },
    async remove(id) {
      return rows.delete(id);
    },
    // Keyset pagination: "rows after this (sort value, id)", not "skip N rows".
    async list({ filters, sortField, direction, after, limit }) {
      let result = [...rows.values()].filter((r) =>
        (!filters.category || r.category === filters.category) &&
        (filters.minPrice === undefined || r.priceInCents >= filters.minPrice) &&
        (filters.maxPrice === undefined || r.priceInCents <= filters.maxPrice) &&
        (!filters.q || r.name.toLowerCase().includes(filters.q.toLowerCase())));
      const order = compare(sortField, direction);
      result.sort(order);
      if (after) result = result.filter((r) => order(r, { [sortField]: after.value, id: after.id }) > 0);
      return result.slice(0, limit).map((r) => ({ ...r }));
    },
    // Offset pagination, kept only for the comparison in the chapter.
    async listByOffset({ offset, limit }) {
      return [...rows.values()].sort(compare('createdAt', -1)).slice(offset, offset + limit);
    },
  };
}
