// file: demos/scheduled-jobs.mjs
// Three instances of the same app, each "scheduling" a nightly report.
import { Queue, Worker } from 'bullmq';
import { setTimeout as sleep } from 'node:timers/promises';
const connection = { host: new URL(process.env.REDIS_URL).hostname, port: 6379, maxRetriesPerRequest: null };

// 1. setInterval in every instance: every instance runs the job.
let runs = 0;
const timers = [1, 2, 3].map(() => setInterval(() => { runs++; }, 500));
await sleep(1600);
timers.forEach(clearInterval);
console.log(`setInterval in 3 instances : ${runs} report runs in 1.6 s (3 per tick)`);

// 2. A BullMQ job scheduler: every instance upserts the same scheduler id; Redis keeps one.
const name = 'reports-demo';
const queues = [1, 2, 3].map(() => new Queue(name, { connection }));
await queues[0].obliterate({ force: true });
let jobRuns = 0;
const workers = [1, 2, 3].map(() => new Worker(name, async () => { jobRuns++; }, { connection }));
for (const q of queues) {
  await q.upsertJobScheduler('nightly-report', { every: 500 }, { name: 'sales-report', data: { format: 'csv' } });
  // in production: { pattern: '0 2 * * *', tz: 'Asia/Kolkata' } = every day at 02:00
}
await sleep(1600);
console.log(`job scheduler, 3 instances: ${jobRuns} report runs in 1.6 s (1 per tick)`);
console.log('schedulers stored:', (await queues[0].getJobSchedulers()).map((s) => `${s.key} every ${s.every} ms`));
await Promise.all(workers.map((w) => w.close()));
await queues[0].obliterate({ force: true });
await Promise.all(queues.map((q) => q.close()));
