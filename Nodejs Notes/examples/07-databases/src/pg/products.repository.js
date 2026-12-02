// file: src/pg/products.repository.js
// The same interface as the in-memory repository of chapter 5, backed by PostgreSQL.
const COLUMNS = { createdAt: 'created_at', priceInCents: 'price_in_cents', name: 'name' };   // allow-list: never interpolate input

// bigint arrives from pg as a string (it can exceed Number's safe range). Convert only when it is safe.
const toId = (v) => { const n = Number(v); if (!Number.isSafeInteger(n)) throw new Error(`id ${v} is too large`); return n; };
const toProduct = (r) => (r ? {
  id: toId(r.id), name: r.name, priceInCents: r.price_in_cents, category: r.category, stock: r.stock,
  createdAt: r.created_at.toISOString(),
} : null);
const SELECT = 'SELECT id, name, price_in_cents, category, stock, created_at FROM products';

export function createPgProductsRepository(pool) {
  return {
    async insert({ name, priceInCents, category, stock = 0 }) {
      const { rows } = await pool.query(
        `INSERT INTO products (name, price_in_cents, category, stock) VALUES ($1, $2, $3, $4)
         RETURNING id, name, price_in_cents, category, stock, created_at`,
        [name, priceInCents, category, stock]);
      return toProduct(rows[0]);
    },
    async findById(id) {
      if (!Number.isSafeInteger(Number(id))) return null;
      return toProduct((await pool.query(`${SELECT} WHERE id = $1`, [id])).rows[0]);
    },
    async findByName(name) {
      return toProduct((await pool.query(`${SELECT} WHERE lower(name) = lower($1)`, [name])).rows[0]);
    },
    async update(id, changes) {
      const map = { name: 'name', priceInCents: 'price_in_cents', category: 'category', stock: 'stock' };
      const entries = Object.entries(changes).filter(([k]) => map[k]);
      if (entries.length === 0) return this.findById(id);
      const set = entries.map(([k], i) => `${map[k]} = $${i + 2}`).join(', ');      // names from the map, values as parameters
      const { rows } = await pool.query(
        `UPDATE products SET ${set} WHERE id = $1 RETURNING id, name, price_in_cents, category, stock, created_at`,
        [id, ...entries.map(([, v]) => v)]);
      return toProduct(rows[0]);
    },
    async remove(id) {
      return (await pool.query('DELETE FROM products WHERE id = $1', [id])).rowCount === 1;
    },
    async list({ filters, sortField, direction, after, limit }) {
      const column = COLUMNS[sortField];
      if (!column) throw new Error(`Cannot sort by ${sortField}`);
      const where = [], params = [];
      const add = (sql, value) => { params.push(value); where.push(sql.replace('?', `$${params.length}`)); };
      if (filters.category) add('category = ?', filters.category);
      if (filters.minPrice !== undefined) add('price_in_cents >= ?', filters.minPrice);
      if (filters.maxPrice !== undefined) add('price_in_cents <= ?', filters.maxPrice);
      if (filters.q) add("lower(name) LIKE '%' || ? || '%'", filters.q.toLowerCase().replace(/[\\%_]/g, '\\$&'));
      if (after) {
        // Row comparison: (a, b) > (x, y) means a > x OR (a = x AND b > y). One index on (column, id) serves it.
        params.push(after.value, after.id);
        where.push(`(${column}, id) ${direction === 1 ? '>' : '<'} ($${params.length - 1}, $${params.length})`);
      }
      params.push(limit);
      const dir = direction === 1 ? 'ASC' : 'DESC';
      const { rows } = await pool.query(
        `${SELECT} ${where.length ? `WHERE ${where.join(' AND ')}` : ''} ORDER BY ${column} ${dir}, id ${dir} LIMIT $${params.length}`,
        params);
      return rows.map(toProduct);
    },
  };
}
