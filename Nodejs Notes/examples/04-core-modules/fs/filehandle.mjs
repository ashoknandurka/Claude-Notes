// file: fs/filehandle.mjs
import { open, writeFile } from 'node:fs/promises';
await writeFile('/tmp/orders.log', 'order 1\norder 2\norder 3\n');

{
  await using file = await open('/tmp/orders.log');   // closed automatically at the end of the block
  for await (const line of file.readLines()) console.log('line:', line);
}

const log = await open('/tmp/orders.log', 'a');       // append mode
await log.appendFile('order 4\n');
await log.close();

const handle = await open('/tmp/orders.log');
const { bytesRead, buffer } = await handle.read(Buffer.alloc(7), 0, 7, 8);   // 7 bytes at position 8
console.log('random access:', buffer.toString(), bytesRead);
await handle.close();
