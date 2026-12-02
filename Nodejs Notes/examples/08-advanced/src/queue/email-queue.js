// file: src/queue/email-queue.js
import { Queue, UnrecoverableError, Worker } from 'bullmq';

const connection = (url) => {
  const u = new URL(url);
  // Workers block on Redis; BullMQ requires maxRetriesPerRequest: null for their connections.
  return { host: u.hostname, port: Number(u.port || 6379), maxRetriesPerRequest: null };
};

export function createEmailQueue(redisUrl = process.env.REDIS_URL, name = 'emails') {
  return new Queue(name, {
    connection: connection(redisUrl),
    defaultJobOptions: {
      attempts: 5,
      backoff: { type: 'exponential', delay: 1_000 },     // 1 s, 2 s, 4 s, 8 s between attempts
      removeOnComplete: { age: 3600, count: 1000 },       // keep Redis memory bounded
      removeOnFail: { age: 7 * 24 * 3600 },               // keep failures a week for inspection
    },
  });
}

export function sendReceiptJob(queue, order) {
  // jobId makes the job idempotent: adding the same order twice creates one job.
  return queue.add('receipt', { orderId: order.id, email: order.email }, { jobId: `receipt-${order.id}` });
}

export function createEmailWorker(sendEmail, { redisUrl = process.env.REDIS_URL, name = 'emails', concurrency = 5 } = {}) {
  return new Worker(name, async (job) => {
    if (!/^[^@\s]+@[^@\s]+$/.test(job.data.email ?? '')) {
      throw new UnrecoverableError(`invalid email for order ${job.data.orderId}`);   // retrying cannot help
    }
    await job.updateProgress(50);
    const messageId = await sendEmail(job.data);              // must be safe to repeat: see the chapter
    return { messageId };
  }, { connection: connection(redisUrl), concurrency });
}
