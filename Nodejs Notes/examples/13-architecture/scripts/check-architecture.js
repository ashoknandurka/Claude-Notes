// file: scripts/check-architecture.js
// Module boundaries, enforced. Usage: node scripts/check-architecture.js [rootDir]   (exit 1 on violations)
// Rules:
//   1. A module imports another module only through its public API (modules/<name>/index.js).
//   2. Domain files (order.js, shipping.js) import nothing but other domain code: no packages, no node:, no I/O.
//   3. Only controllers and src/app.js import express: HTTP stays at the edge.
//   4. src/shared imports no module: shared code must not depend on business code.
import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const DOMAIN_FILES = new Set(['order.js', 'shipping.js']);

function* jsFiles(dir) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) yield* jsFiles(path);
    else if (entry.name.endsWith('.js')) yield path;
  }
}

const importsOf = (source) => [...source.matchAll(/^\s*(?:import|export)\b[^'"]*?from\s+['"]([^'"]+)['"]/gm)].map((m) => m[1]);
const moduleOf = (path, src) => { const parts = relative(src, path).split(sep); return parts[0] === 'modules' ? parts[1] : null; };

export function checkArchitecture(root) {
  const src = join(root, 'src');
  const violations = [];
  for (const file of jsFiles(src)) {
    const rel = relative(root, file);
    const from = moduleOf(file, src);
    const inShared = relative(src, file).startsWith(`shared${sep}`);
    for (const spec of importsOf(readFileSync(file, 'utf8'))) {
      const isRelative = spec.startsWith('.');
      const target = isRelative ? resolve(dirname(file), spec) : null;
      const to = target ? moduleOf(target, src) : null;
      if (to && from && to !== from && relative(join(src, 'modules', to), target) !== 'index.js') {
        violations.push(`${rel}: imports ${spec} (rule 1: use modules/${to}/index.js)`);
      }
      if (DOMAIN_FILES.has(file.split(sep).at(-1)) && (!isRelative || moduleOf(target, src) !== from) && !spec.endsWith('shared/errors.js')) {
        violations.push(`${rel}: imports ${spec} (rule 2: domain code stays pure)`);
      }
      if (spec === 'express' && !file.endsWith('.controller.js') && rel !== join('src', 'app.js')) {
        violations.push(`${rel}: imports express (rule 3: HTTP only in controllers)`);
      }
      if (inShared && to) violations.push(`${rel}: imports ${spec} (rule 4: shared must not depend on modules)`);
    }
  }
  return violations;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const root = resolve(process.argv[2] ?? join(dirname(fileURLToPath(import.meta.url)), '..'));
  const violations = checkArchitecture(root);
  for (const v of violations) console.log(v);
  console.log(`${violations.length} violation(s)`);
  process.exitCode = violations.length ? 1 : 0;
}
