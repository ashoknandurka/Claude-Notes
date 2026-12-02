// file: src/products/products.repository.js
export function createProductsRepository() {
  const rows = new Map([
    [1, { id: 1, name: 'Keyboard', priceInCents: 4999 }],
    [2, { id: 2, name: 'Mouse', priceInCents: 1999 }],
  ]);
  let nextId = 3;

  return {
    async findAll() { return [...rows.values()]; },
    async findById(id) { return rows.get(id) ?? null; },
    async insert(data) {
      const row = { id: nextId++, ...data };
      rows.set(row.id, row);
      return row;
    },
  };
}
