// file: src/mongo/products.repository.js
// The same interface as the in-memory repository of chapter 5, backed by MongoDB.
import mongoose from 'mongoose';

// sanitizeFilter (see connection.js) neutralizes every $operator, including our own.
// trusted() marks operators that this code wrote, as opposed to values that came from a user.
const op = (operators) => mongoose.trusted(operators);

const FIELDS = { createdAt: 'createdAt', priceInCents: 'priceInCents', name: 'name' };

const toProduct = (doc) => doc && ({
  id: String(doc._id), name: doc.name, priceInCents: doc.priceInCents, category: doc.category,
  stock: doc.stock, createdAt: doc.createdAt.toISOString(),
});
const toObjectId = (id) => (mongoose.isValidObjectId(id) ? new mongoose.Types.ObjectId(String(id)) : null);

export function createMongoProductsRepository({ Product }) {
  return {
    async insert(data) {
      return toProduct(await Product.create(data));
    },
    async findById(id) {
      const _id = toObjectId(id);
      return _id ? toProduct(await Product.findById(_id).lean()) : null;   // lean: plain object, no document overhead
    },
    async findByName(name) {
      return toProduct(await Product.findOne({ nameLower: name.toLowerCase() }).lean());
    },
    async update(id, changes) {
      const _id = toObjectId(id);
      if (!_id) return null;
      const set = { ...changes, ...(changes.name && { nameLower: changes.name.toLowerCase() }) };
      return toProduct(await Product.findByIdAndUpdate(_id, { $set: set }, { returnDocument: 'after', runValidators: true }).lean());
    },
    async remove(id) {
      const _id = toObjectId(id);
      return _id ? (await Product.deleteOne({ _id })).deletedCount === 1 : false;
    },
    async list({ filters, sortField, direction, after, limit }) {
      const field = FIELDS[sortField];
      if (!field) throw new Error(`Cannot sort by ${sortField}`);
      const query = {};
      if (filters.category) query.category = filters.category;
      if (filters.minPrice !== undefined || filters.maxPrice !== undefined) {
        query.priceInCents = op({ ...(filters.minPrice !== undefined && { $gte: filters.minPrice }), ...(filters.maxPrice !== undefined && { $lte: filters.maxPrice }) });
      }
      if (filters.q) query.nameLower = op({ $regex: escapeRegex(filters.q.toLowerCase()) });
      if (after) {
        // Keyset: rows after (value, id) in the sort order.
        const cmp = direction === 1 ? '$gt' : '$lt';
        const value = field === 'createdAt' ? new Date(after.value) : after.value;
        query.$or = [{ [field]: op({ [cmp]: value }) }, { [field]: value, _id: op({ [cmp]: toObjectId(after.id) }) }];
      }
      const rows = await Product.find(query).sort({ [field]: direction, _id: direction }).limit(limit).lean();
      return rows.map(toProduct);
    },
  };
}

// User text inside a regular expression must be escaped, or ".*" and "(a+)+" become patterns (chapter 3: ReDoS).
const escapeRegex = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
