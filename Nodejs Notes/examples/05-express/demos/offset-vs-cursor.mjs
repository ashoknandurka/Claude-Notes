// file: demos/offset-vs-cursor.mjs
import { createProductsRepository } from '../src/modules/products/products.repository.js';
import { createProductsService } from '../src/modules/products/products.service.js';

let t = 0;
const repo = createProductsRepository({ now: () => new Date(1e12 + (t += 1000)) });
for (let i = 1; i <= 6; i++) await repo.insert({ name: `P${i}`, priceInCents: 100, category: 'books', stock: 1 });
const service = createProductsService(repo);
const names = (rows) => rows.map((r) => r.name).join(' ');

// Newest first, 3 per page. Between page 1 and page 2, a new product is added.
const offset1 = await repo.listByOffset({ offset: 0, limit: 3 });
const cursor1 = await service.list({ limit: 3, sort: '-createdAt' });
await repo.insert({ name: 'NEW', priceInCents: 100, category: 'books', stock: 1 });
const offset2 = await repo.listByOffset({ offset: 3, limit: 3 });
const cursor2 = await service.list({ limit: 3, sort: '-createdAt', cursor: cursor1.nextCursor });

console.log('offset page 1:', names(offset1), '| page 2:', names(offset2));
console.log('cursor page 1:', names(cursor1.data), '| page 2:', names(cursor2.data));
console.log('cursor:', cursor1.nextCursor, '=', Buffer.from(cursor1.nextCursor, 'base64url').toString());
