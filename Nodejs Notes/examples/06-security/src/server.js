// file: src/server.js
import { createApp } from './app.js';
import { loadConfig } from './config.js';

let config;
try {
  config = loadConfig();
} catch (err) {
  console.error(err.message);                 // which variable is wrong, never its value
  process.exit(1);
}
const app = createApp({ config });
const server = app.listen(config.PORT, () => console.log('listening with config', config));
process.once('SIGTERM', () => server.close());
