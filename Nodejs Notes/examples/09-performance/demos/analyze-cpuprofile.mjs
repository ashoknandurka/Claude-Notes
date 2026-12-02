// file: demos/analyze-cpuprofile.mjs
// Prints the functions with the most "self time" in a .cpuprofile (the format Chrome DevTools also opens).
import { readFile } from 'node:fs/promises';

export async function topFunctions(file, n = 8) {
  const profile = JSON.parse(await readFile(file, 'utf8'));
  const byId = new Map(profile.nodes.map((node) => [node.id, node]));
  const selfTime = new Map();
  const intervals = profile.timeDeltas;
  profile.samples.forEach((id, i) => {                              // each sample: the function running at that moment
    const { callFrame } = byId.get(id);
    const where = callFrame.url ? `${callFrame.url.split('/').slice(-2).join('/')}:${callFrame.lineNumber + 1}` : '(native)';
    const key = `${callFrame.functionName || '(anonymous)'}  ${where}`;
    selfTime.set(key, (selfTime.get(key) ?? 0) + (intervals[i] ?? 0));
  });
  const total = [...selfTime.values()].reduce((a, b) => a + b, 0);
  return [...selfTime].sort((a, b) => b[1] - a[1]).slice(0, n)
    .map(([name, us]) => `${((us / total) * 100).toFixed(1).padStart(5)}%  ${name}`);
}
if (import.meta.main) (await topFunctions(process.argv[2])).forEach((l) => console.log(l));
