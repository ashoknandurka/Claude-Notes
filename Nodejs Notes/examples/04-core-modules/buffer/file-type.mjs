// file: buffer/file-type.mjs
import { open } from 'node:fs/promises';

const SIGNATURES = [
  { type: 'image/png', bytes: [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a] },
  { type: 'image/jpeg', bytes: [0xff, 0xd8, 0xff] },
  { type: 'application/pdf', bytes: [0x25, 0x50, 0x44, 0x46, 0x2d] },          // %PDF-
];

// Detect the real type from the first bytes, not from the name or the client's header.
export function detectType(head) {
  for (const { type, bytes } of SIGNATURES) {
    if (Buffer.from(bytes).equals(head.subarray(0, bytes.length))) return type;
  }
  return null;
}
export async function detectFileType(path) {
  await using file = await open(path);
  const { buffer, bytesRead } = await file.read(Buffer.alloc(8), 0, 8, 0);
  return detectType(buffer.subarray(0, bytesRead));
}
if (import.meta.main) {
  const { writeFile } = await import('node:fs/promises');
  await writeFile('/tmp/fake.png', '<script>alert(1)</script>');
  await writeFile('/tmp/real.pdf', '%PDF-1.7\n...');
  console.log('fake.png is', await detectFileType('/tmp/fake.png'));
  console.log('real.pdf is', await detectFileType('/tmp/real.pdf'));
}
