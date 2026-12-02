// file: src/modules/catalog/catalog.repository.js
// The repository pattern: the only code in the catalog module that knows how products are stored.
// Both implementations pass the same contract test (test/repository.contract.test.js).

export function createMemoryProductRepository({ state }) {
  const copy = (p) => (p ? { ...p } : null);
  return {
    async add(product) { state.products.set(product.id, { ...product }); },
    async findByIds(ids) { return ids.map((id) => copy(state.products.get(id))).filter(Boolean); },
    async decrementStock(id, quantity) {
      const p = state.products.get(id);
      if (!p || p.stock < quantity) return false;
      p.stock -= quantity;
      return true;
    },
    async incrementStock(id, quantity) {
      const p = state.products.get(id);
      if (p) p.stock += quantity;
    },
  };
}

export function createSqliteProductRepository({ db }) {
  const insert = db.prepare('INSERT INTO products (id, name, price_cents, weight_grams, stock) VALUES (?, ?, ?, ?, ?)');
  const byId = db.prepare('SELECT * FROM products WHERE id = ?');
  // One statement checks and changes stock, so two buyers cannot both take the last item.
  const take = db.prepare('UPDATE products SET stock = stock - ? WHERE id = ? AND stock >= ?');
  const give = db.prepare('UPDATE products SET stock = stock + ? WHERE id = ?');
  const toProduct = (r) => ({ id: r.id, name: r.name, priceCents: r.price_cents, weightGrams: r.weight_grams, stock: r.stock });
  return {
    async add(p) { insert.run(p.id, p.name, p.priceCents, p.weightGrams, p.stock); },
    async findByIds(ids) { return ids.map((id) => byId.get(id)).filter(Boolean).map(toProduct); },
    async decrementStock(id, quantity) { return take.run(quantity, id, quantity).changes === 1; },
    async incrementStock(id, quantity) { give.run(quantity, id); },
  };
}
