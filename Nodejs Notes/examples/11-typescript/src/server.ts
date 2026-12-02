// file: src/server.ts
import { createApp } from './app.ts';
import { createMemoryProductRepository } from './products/repository.ts';

const port = Number(process.env['PORT'] ?? 3000);   // noUncheckedIndexedAccess: env values may be undefined
const app = createApp({ products: createMemoryProductRepository() });
const server = app.listen(port, () => console.log(`listening on ${port}`));
process.once('SIGTERM', () => server.close());
