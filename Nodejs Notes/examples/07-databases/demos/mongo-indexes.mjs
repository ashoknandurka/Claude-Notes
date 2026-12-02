// file: demos/mongo-indexes.mjs
import mongoose from 'mongoose';
import { seedMongo } from './mongo-seed.js';
const { conn, Product } = await seedMongo();

async function explain(label, run) {
  const plan = await run().explain('executionStats');
  const stats = plan.executionStats;
  const stages = JSON.stringify(plan.queryPlanner.winningPlan).match(/"stage":"(\w+)"/g).map((s) => s.slice(9, -1));
  console.log(label.padEnd(38), `${stages.join(' <- ').padEnd(28)} examined ${String(stats.totalDocsExamined).padStart(6)} docs, returned ${stats.nReturned}`);
}
const query = { category: 'books', priceInCents: mongoose.trusted({ $gte: 1000, $lte: 1200 }) };   // see connection.js

await explain('category + price range, sorted by price', () => Product.find(query).sort({ priceInCents: 1 }).limit(20));
await explain('the same, no index usable', () => Product.find(query).sort({ priceInCents: 1 }).limit(20).hint({ $natural: 1 }));
await explain('stock < 1 (no index on stock)', () => Product.find({ stock: mongoose.trusted({ $lt: 1 }) }).limit(20));
await explain('sort by name (no index on name)', () => Product.find({}).sort({ name: 1 }).limit(20));
await explain('covered: only indexed fields', () => Product.find(query, { _id: 1, priceInCents: 1, category: 1 }).sort({ priceInCents: 1 }).limit(20));
console.log('indexes:', (await Product.listIndexes()).map((i) => JSON.stringify(i.key)).join(' '));
await conn.close();
