// file: heap.mjs
import v8 from 'node:v8';
const mb = (n) => Math.round(n / 1024 / 1024) + ' MB';

console.log('old-space limit:', mb(v8.getHeapStatistics().heap_size_limit));
const report = (label) => {
  const m = process.memoryUsage();
  console.log(label, '| rss', mb(m.rss), '| heapUsed', mb(m.heapUsed), '| external', mb(m.external));
};
report('start        ');
const objects = Array.from({ length: 500_000 }, (_, i) => ({ id: i }));
report('500k objects ');
const buf = Buffer.alloc(100 * 1024 * 1024, 1);
report('100 MB buffer');
console.log(objects.length, buf.length);
