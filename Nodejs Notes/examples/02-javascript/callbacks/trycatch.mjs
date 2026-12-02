// file: callbacks/trycatch.mjs
process.on('uncaughtException', (e) => { console.log('uncaughtException:', e.message); });
try {
  setTimeout(() => { throw new Error('thrown later'); }, 1);
  console.log('try block finished');
} catch {
  console.log('never reached');
}
