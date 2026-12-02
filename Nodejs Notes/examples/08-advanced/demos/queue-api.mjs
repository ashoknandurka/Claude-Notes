// file: demos/queue-api.mjs
// The same endpoint, sending the receipt inline or through a queue.
import express from 'express';
import { QueueEvents } from 'bullmq';
import { setTimeout as sleep } from 'node:timers/promises';
import { createEmailQueue, createEmailWorker, sendReceiptJob } from '../src/queue/email-queue.js';

const sendEmail = async () => { await sleep(800); return 'smtp-123'; };   // a slow email provider
const queue = createEmailQueue(undefined, 'emails-demo');
await queue.obliterate({ force: true });
const worker = createEmailWorker(sendEmail, { name: 'emails-demo' });
const events = new QueueEvents('emails-demo', { connection: { host: new URL(process.env.REDIS_URL).hostname, port: 6379 } });

let nextId = 1;
const app = express();
app.post('/orders-inline', async (req, res) => { const id = nextId++; await sendEmail({ orderId: id }); res.status(201).json({ id }); });
app.post('/orders-queued', async (req, res) => {
  const id = nextId++;
  await sendReceiptJob(queue, { id, email: 'asha@example.com' });
  res.status(201).json({ id });
});
const server = app.listen(0);
await new Promise((r) => server.once('listening', r));
for (const path of ['/orders-inline', '/orders-queued']) {
  const t = performance.now();
  const { id } = await (await fetch(`http://localhost:${server.address().port}${path}`, { method: 'POST' })).json();
  console.log(`${path.padEnd(15)} responded in ${Math.round(performance.now() - t)} ms`);
  if (path.endsWith('queued')) {
    const job = await queue.getJob(`receipt-${id}`);
    const t2 = performance.now();
    const result = await job.waitUntilFinished(events);
    console.log(`  the worker sent the email ${Math.round(performance.now() - t2)} ms after the response:`, result);
  }
}
server.close();
await worker.close(); await events.close(); await queue.obliterate({ force: true }); await queue.close();
