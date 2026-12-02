// file: src/server.js
import { loadConfig } from './config.js';
import { createApp } from './app.js';

const config = loadConfig();
const app = createApp({ config });
const server = app.listen(config.PORT, (err) => {           // Express 5 passes listen errors here
  if (err) { console.error(`cannot listen: ${err.message}`); process.exit(1); }
  console.log(`shop-api listening on port ${server.address().port} (${config.NODE_ENV})`);
});
server.keepAliveTimeout = 65_000;                            // above a typical load balancer's 60 s

for (const signal of ['SIGINT', 'SIGTERM']) {
  process.once(signal, () => server.close(() => console.log('closed')));   // full version: chapter 9
}
