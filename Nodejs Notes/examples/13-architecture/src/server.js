// file: src/server.js
// Process entry point: read configuration, build the container, start HTTP. (Chapter 12 has the production version.)
import { createContainer } from './composition-root.js';
import { createApp } from './app.js';
import { seed } from './seed.js';

const config = {
  storage: process.env.STORAGE ?? 'memory',            // memory | sqlite
  sqlitePath: process.env.SQLITE_PATH ?? ':memory:',
  payments: { provider: 'fake' },
};
const container = createContainer(config);
await seed(container.catalog);
const server = createApp(container).listen(Number(process.env.PORT ?? 3000), () => {
  console.log(`listening on ${server.address().port} with ${config.storage} storage`);
});
process.once('SIGTERM', () => server.close());
