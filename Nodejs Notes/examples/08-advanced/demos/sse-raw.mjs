// file: demos/sse-raw.mjs
// What an SSE stream looks like on the wire.
import express from 'express';
import { createRedis } from '../src/redis.js';
import { sseHandler } from '../src/realtime/sse.js';

const sub = createRedis(), pub = createRedis();
const app = express();
app.get('/orders/:id/events', sseHandler(sub, { heartbeatMs: 150, historyFor: async () => [{ id: 1, type: 'status', data: { status: 'paid' } }] }));
const server = app.listen(0, async () => {
  const ac = new AbortController();
  const res = await fetch(`http://localhost:${server.address().port}/orders/42/events`, { signal: ac.signal });
  setTimeout(() => pub.publish('order:42', JSON.stringify({ id: 2, type: 'status', data: { status: 'shipped' } })), 100);
  setTimeout(() => ac.abort(), 400);
  let text = '';
  try { for await (const chunk of res.body) text += Buffer.from(chunk).toString(); } catch { /* aborted */ }
  console.log(text.trimEnd());
  server.close(); server.closeAllConnections(); await sub.quit(); await pub.quit();
});
