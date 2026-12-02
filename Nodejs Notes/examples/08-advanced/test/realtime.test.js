// file: test/realtime.test.js
import assert from 'node:assert/strict';
import { after, test } from 'node:test';
import http from 'node:http';
import express from 'express';
import { setTimeout as sleep } from 'node:timers/promises';
import { createRedis } from '../src/redis.js';
import { sseHandler } from '../src/realtime/sse.js';
import { attachWebSocketServer } from '../src/realtime/ws-server.js';

const clients = [];
const redis = (...a) => { const c = createRedis(...a); clients.push(c); return c; };
after(() => Promise.all(clients.map((c) => c.quit().catch(() => {}))));

async function readEvents(res, count) {
  const events = [];
  const decoder = new TextDecoder();
  let buffer = '';
  for await (const chunk of res.body) {
    buffer += decoder.decode(chunk, { stream: true });
    let i;
    while ((i = buffer.indexOf('\n\n')) >= 0) {
      const block = buffer.slice(0, i); buffer = buffer.slice(i + 2);
      const data = /^data: (.*)$/m.exec(block);
      if (data) events.push({ id: /^id: (.*)$/m.exec(block)?.[1], type: /^event: (.*)$/m.exec(block)?.[1], data: JSON.parse(data[1]) });
      if (events.length === count) return events;
    }
  }
  return events;
}

test('SSE: an event published on one instance reaches a client connected to another; history is replayed', async () => {
  const history = [{ id: 1, type: 'status', data: { status: 'paid' } }, { id: 2, type: 'status', data: { status: 'packed' } }];
  const start = async () => {
    const app = express();
    app.get('/orders/:id/events', sseHandler(redis(), { historyFor: async () => history }));
    const s = app.listen(0); await new Promise((r) => s.once('listening', r)); return s;
  };
  const [a, b] = [await start(), await start()];
  try {
    const ac = new AbortController();
    const res = await fetch(`http://localhost:${b.address().port}/orders/7/events`, { headers: { 'last-event-id': '1' }, signal: ac.signal });
    assert.equal(res.headers.get('content-type'), 'text/event-stream');
    const reading = readEvents(res, 2);
    await sleep(100);
    await redis().publish('order:8', JSON.stringify({ id: 99, type: 'status', data: { status: 'someone else' } }));
    await redis().publish('order:7', JSON.stringify({ id: 3, type: 'status', data: { status: 'shipped' } }));   // from "instance a"
    const events = await reading;
    assert.deepEqual(events.map((e) => [e.id, e.data.status]), [['2', 'packed'], ['3', 'shipped']]);
    ac.abort();
  } finally { a.close(); b.close(); a.closeAllConnections(); b.closeAllConnections(); }
});

test('SSE: one instance, two orders: each stream gets only its own events; channels are released', async () => {
  const sub = redis(), pub = redis();
  const app = express();
  app.get('/orders/:id/events', sseHandler(sub));
  const s = app.listen(0); await new Promise((r) => s.once('listening', r));
  try {
    const open = (id) => { const ac = new AbortController(); return fetch(`http://localhost:${s.address().port}/orders/${id}/events`, { signal: ac.signal }).then((res) => ({ res, ac })); };
    const [seven, eight, idle8] = [await open(7), await open(8), await open(8)];   // idle8 stays open, unread
    const got7 = readEvents(seven.res, 1), got8 = readEvents(eight.res, 1);
    await sleep(100);
    await pub.publish('order:8', JSON.stringify({ id: 1, type: 'status', data: { status: 'for 8' } }));
    await pub.publish('order:7', JSON.stringify({ id: 1, type: 'status', data: { status: 'for 7' } }));
    assert.equal((await got7)[0].data.status, 'for 7');
    assert.equal((await got8)[0].data.status, 'for 8');
    await sleep(100);                                          // readEvents stopped reading: those two streams closed
    const [, n7, , n8] = await pub.pubsub('NUMSUB', 'order:7', 'order:8');
    assert.deepEqual([n7, n8], [0, 1]);                       // 7 released; 8 still watched by idle8
    idle8.ac.abort();
    await sleep(100);
    assert.deepEqual((await pub.pubsub('NUMSUB', 'order:8')).at(-1), 0);
  } finally { s.close(); s.closeAllConnections(); }
});

test('WebSocket: authentication on upgrade, and messages fan out across instances', async () => {
  const authenticate = async (req) => {
    const token = new URL(req.url, 'http://x').searchParams.get('token');
    return token === 'good' ? { name: 'Asha' } : null;
  };
  const servers = [], wsss = [];
  for (let i = 0; i < 2; i++) {
    const server = http.createServer();
    wsss.push(attachWebSocketServer(server, { publisher: redis(), subscriber: redis(), authenticate }));
    server.listen(0); await new Promise((r) => server.once('listening', r));
    servers.push(server);
  }
  try {
    const open = (server, token) => new Promise((resolve, reject) => {
      const ws = new WebSocket(`ws://localhost:${server.address().port}/?token=${token}`);
      ws.onopen = () => resolve(ws);
      ws.onerror = () => reject(new Error('rejected'));
    });
    await assert.rejects(open(servers[0], 'bad'), /rejected/);
    const [one, two] = [await open(servers[0], 'good'), await open(servers[1], 'good')];
    await sleep(100);
    const received = new Promise((r) => { two.onmessage = (e) => r(JSON.parse(e.data)); });
    one.send(JSON.stringify({ text: 'hello from instance 1' }));
    const msg = await received;
    assert.equal(msg.text, 'hello from instance 1');
    assert.equal(msg.from, 'Asha');
    one.close(); two.close();
  } finally {
    wsss.forEach((w) => w.close());
    servers.forEach((s) => { s.close(); s.closeAllConnections(); });
  }
});
