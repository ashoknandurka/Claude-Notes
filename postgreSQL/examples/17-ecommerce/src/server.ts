import { app } from './app.js';
import { config, pool } from './db.js';
const server = app.listen(config.PORT, () => console.log(`listening on http://localhost:${config.PORT}`));
for (const s of ['SIGTERM', 'SIGINT'] as const) process.once(s, () => {
  server.close(async () => { await pool.end(); console.log('shutdown complete'); });
  setTimeout(() => process.exit(1), 10_000).unref();
});
