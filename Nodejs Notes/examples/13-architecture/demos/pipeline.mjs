// file: demos/pipeline.mjs
// The middleware pattern around a use case: the order steps run in, and the order they finish.
import { z } from 'zod';
import { logged, pipeline, timed, validate } from '../src/shared/pipeline.js';

const trace = (name) => async (ctx, next) => {
  console.log(`  -> ${name}`);
  try { return await next(); } finally { console.log(`  <- ${name}`); }
};
const handler = async (input) => { console.log(`     handler(${JSON.stringify(input)})`); return 'done'; };
const schema = z.object({ quantity: z.number().int().min(1) });
const run = pipeline([trace('outer'), trace('inner'), validate(schema)], handler);

console.log('valid input:');
console.log('  result:', await run({ quantity: 2, extra: 'stripped by the schema' }));
console.log('invalid input:');
await run({ quantity: 0 }).catch((err) => console.log('  error:', err.name, err.issues[0].path.join('.'), err.issues[0].message));

console.log('the logged and timed steps used for placeOrder:');
const timings = [];
const placeOrder = pipeline([logged('placeOrder', (l) => console.log(`  ${l}`)), timed('placeOrder', (n, ms) => timings.push(ms))],
  async () => { throw Object.assign(new Error('declined'), { code: 'payment_failed' }); });
await placeOrder({}).catch(() => {});
console.log(`  timings recorded: ${timings.length} (also for failures)`);
