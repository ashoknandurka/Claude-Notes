// file: test/queue.test.js
import assert from 'node:assert/strict';
import { after, test } from 'node:test';
import { randomUUID } from 'node:crypto';
import { QueueEvents } from 'bullmq';
import { createEmailQueue, createEmailWorker, sendReceiptJob } from '../src/queue/email-queue.js';

const name = `emails-test-${randomUUID().slice(0, 8)}`;
const queue = createEmailQueue(undefined, name);
const events = new QueueEvents(name, { connection: { host: new URL(process.env.REDIS_URL).hostname, port: 6379 } });
const closers = [];
after(async () => { await Promise.all(closers.map((c) => c.close())); await events.close(); await queue.obliterate({ force: true }); await queue.close(); });

test('a job is processed by a worker and returns a result', async () => {
  const sent = [];
  closers.push(createEmailWorker(async (data) => { sent.push(data.orderId); return 'msg-1'; }, { name }));
  await events.waitUntilReady();
  const job = await sendReceiptJob(queue, { id: 1, email: 'asha@example.com' });
  assert.deepEqual(await job.waitUntilFinished(events, 5000), { messageId: 'msg-1' });
  assert.deepEqual(sent, [1]);
});

test('adding the same order twice creates one job (jobId)', async () => {
  const a = await sendReceiptJob(queue, { id: 2, email: 'b@example.com' });
  const b = await sendReceiptJob(queue, { id: 2, email: 'b@example.com' });
  assert.equal(a.id, b.id);
  await a.waitUntilFinished(events, 5000);
});

test('transient failures are retried with backoff; invalid data fails at once', async () => {
  await Promise.all(closers.splice(0).map((c) => c.close()));
  let calls = 0;
  closers.push(createEmailWorker(async () => { if (++calls < 3) throw new Error('SMTP timeout'); return 'ok'; }, { name }));
  const job = await queue.add('receipt', { orderId: 3, email: 'c@example.com' }, { backoff: { type: 'fixed', delay: 50 } });
  await job.waitUntilFinished(events, 5000);
  assert.equal(calls, 3);
  assert.equal((await queue.getJob(job.id)).attemptsMade, 3);

  const bad = await sendReceiptJob(queue, { id: 4, email: 'not-an-email' });
  await assert.rejects(bad.waitUntilFinished(events, 5000), /invalid email/);
  assert.equal((await queue.getJob(bad.id)).attemptsMade, 1);          // UnrecoverableError: no retries
  assert.equal(await queue.getJobState(bad.id), 'failed');
});
