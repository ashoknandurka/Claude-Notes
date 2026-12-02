// file: src/server.js
import { config } from '#config';
import { createApp } from './app.js';

const server = createApp();

server.on('error', (err) => {
  console.error(`server error: ${err.message}`);
  process.exit(1);
});

server.listen(config.port, () => {
  console.log(`shop-api (${config.nodeEnv}) listening on port ${server.address().port}`);
});

for (const signal of ['SIGINT', 'SIGTERM']) {
  process.once(signal, () => {
    console.log(`${signal} received, closing`);
    server.close(() => console.log('closed'));
  });
}
