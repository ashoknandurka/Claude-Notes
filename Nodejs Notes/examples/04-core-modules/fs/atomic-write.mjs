// file: fs/atomic-write.mjs
import { open, rename, rm } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import path from 'node:path';

// Readers see either the old file or the new one, never a half-written one.
export async function writeFileAtomic(target, data) {
  const temp = path.join(path.dirname(target), `.${path.basename(target)}.${randomUUID()}.tmp`);
  let handle;
  try {
    handle = await open(temp, 'wx');               // same directory: rename cannot cross disks
    await handle.writeFile(data);
    await handle.sync();                           // flush to disk before the rename
    await handle.close();
    handle = null;
    await rename(temp, target);                    // atomic replace on POSIX systems
  } catch (err) {
    await handle?.close();
    await rm(temp, { force: true });
    throw err;
  }
}
