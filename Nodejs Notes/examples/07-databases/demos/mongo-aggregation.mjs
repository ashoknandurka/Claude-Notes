// file: demos/mongo-aggregation.mjs
import { seedMongo } from './mongo-seed.js';
const { conn, Order } = await seedMongo();

// Revenue per month for 2026, paid orders only, plus the best-selling product of each month.
const report = await Order.aggregate([
  { $match: { status: 'paid', createdAt: { $gte: new Date('2026-01-01'), $lt: new Date('2027-01-01') } } },   // filter first: uses indexes
  { $unwind: '$items' },
  { $group: {
    _id: { month: { $month: '$createdAt' }, product: '$items.name' },
    units: { $sum: '$items.quantity' },
    revenue: { $sum: { $multiply: ['$items.priceInCents', '$items.quantity'] } },
  } },
  { $sort: { '_id.month': 1, units: -1 } },
  { $group: { _id: '$_id.month', revenue: { $sum: '$revenue' }, topProduct: { $first: '$_id.product' }, topUnits: { $first: '$units' } } },
  { $sort: { _id: 1 } },
  { $limit: 3 },
]);
console.table(report.map((r) => ({ month: r._id, revenue: (r.revenue / 100).toFixed(2), topProduct: r.topProduct, units: r.topUnits })));

// $lookup joins another collection: here, products of the first two orders.
const joined = await Order.aggregate([
  { $sort: { _id: 1 } }, { $limit: 2 },
  { $lookup: { from: 'products', localField: 'items.productId', foreignField: '_id', as: 'products',
    pipeline: [{ $project: { _id: 0, name: 1, stock: 1 } }] } },
  { $project: { _id: 0, total: '$totalInCents', products: 1 } },
]);
console.log(JSON.stringify(joined));

// $facet: one page of results and the total count, in one round trip.
const [page] = await Order.aggregate([
  { $match: { status: 'cancelled' } },
  { $facet: { rows: [{ $sort: { createdAt: -1 } }, { $limit: 2 }, { $project: { _id: 0, totalInCents: 1 } }], total: [{ $count: 'n' }] } },
]);
console.log('cancelled orders:', page.total[0].n, '| first page:', JSON.stringify(page.rows));
await conn.close();
