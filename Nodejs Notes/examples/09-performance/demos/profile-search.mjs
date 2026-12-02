// file: demos/profile-search.mjs
// Measure, profile, fix, measure again.
import { readdir, rm } from 'node:fs/promises';
import { load, loud, row, startServer } from './lib.mjs';
import { topFunctions } from './analyze-cpuprofile.mjs';

const dir = '/tmp/profiles';
await rm(dir, { recursive: true, force: true });

for (const version of ['slow', 'fast']) {
  const server = await startServer({ ...loud, SEARCH: version, LOAD_SHEDDING: '0' }, ['--cpu-prof', `--cpu-prof-dir=${dir}/${version}`]);
  const r = await load(server.url, { path: '/products/search?q=keyboard', connections: 20, duration: 5 });
  await server.stop();                                               // the profile is written when the process exits
  console.log(row(`search, ${version} version`, r));
  if (version === 'slow') {
    const [file] = await readdir(`${dir}/slow`);
    console.log('  where the CPU time went (self time):');
    (await topFunctions(`${dir}/slow/${file}`, 6)).forEach((l) => console.log('   ', l));
  }
}
