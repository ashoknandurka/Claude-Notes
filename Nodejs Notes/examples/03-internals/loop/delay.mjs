// file: loop/delay.mjs
import { monitorEventLoopDelay, performance } from 'node:perf_hooks';
const block = (ms) => { const end = performance.now() + ms; while (performance.now() < end); };
const h = monitorEventLoopDelay({ resolution: 10 });

async function measure(label, blockMs) {
  h.enable(); h.reset();
  const elu0 = performance.eventLoopUtilization();
  for (let i = 0; i < 10; i++) { block(blockMs); await new Promise((r) => setTimeout(r, 50)); }
  const elu = performance.eventLoopUtilization(elu0).utilization;
  h.disable();
  console.log(label, '| p50', Math.round(h.percentile(50) / 1e6), 'ms | max', Math.round(h.max / 1e6), 'ms | utilization', elu.toFixed(2));
}
await measure('idle          ', 0);
await measure('block 5 ms    ', 5);
await measure('block 100 ms  ', 100);
