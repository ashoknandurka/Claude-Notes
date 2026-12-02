// file: path/safe-join.mjs
import path from 'node:path';
import { realpath } from 'node:fs/promises';

// Resolve a user-supplied name inside a base directory, or throw.
export function safeJoin(baseDir, userPath) {
  if (typeof userPath !== 'string' || userPath.includes('\0')) throw new Error('invalid path');
  const base = path.resolve(baseDir);
  const target = path.resolve(base, userPath);
  const rel = path.relative(base, target);
  // isAbsolute matters on Windows, where another drive gives an absolute relative path
  if (rel === '' || rel === '..' || rel.startsWith(`..${path.sep}`) || path.isAbsolute(rel)) {
    throw new Error('path escapes the base directory');
  }
  return target;
}

// Also follows symbolic links, which safeJoin alone cannot see.
export async function safeRealPath(baseDir, userPath) {
  const base = await realpath(baseDir);
  const real = await realpath(safeJoin(base, userPath));
  safeJoin(base, path.relative(base, real));
  return real;
}
