// file: demos/mongo-seed.js
// Creates a demo database with 50,000 products and 20,000 orders.
import { connectMongo } from '../src/mongo/connection.js';
import { registerModels } from '../src/mongo/models.js';

export async function seedMongo(dbName = 'shop_demo') {
  const conn = await connectMongo(process.env.MONGO_URL, { dbName });
  await conn.dropDatabase();
  const models = registerModels(conn);
  await models.Product.syncIndexes();
  const categories = ['books', 'games', 'music', 'electronics'];
  const products = Array.from({ length: 50_000 }, (_, i) => ({
    name: `Product ${i}`, nameLower: `product ${i}`, priceInCents: (i * 37) % 20_000, category: categories[i % 4], stock: i % 50,
    createdAt: new Date(Date.UTC(2026, i % 12, 1 + (i % 28))), updatedAt: new Date(),
  }));
  await models.Product.collection.insertMany(products);       // the driver directly: fast bulk insert
  const ids = (await models.Product.find({}, { _id: 1, priceInCents: 1, name: 1 }).limit(500).lean());
  const orders = Array.from({ length: 20_000 }, (_, i) => {
    const p = ids[i % ids.length];
    const quantity = 1 + (i % 3);
    return { userId: ids[(i * 7) % 100]._id, items: [{ productId: p._id, name: p.name, priceInCents: p.priceInCents, quantity }],
      totalInCents: p.priceInCents * quantity, status: i % 10 === 0 ? 'cancelled' : 'paid',
      createdAt: new Date(Date.UTC(2026, i % 12, 1 + (i % 28))), updatedAt: new Date() };
  });
  await models.Order.collection.insertMany(orders);
  return { conn, ...models };
}
