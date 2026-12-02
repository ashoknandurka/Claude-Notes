// file: runtime/unref.mjs
const t = setInterval(() => console.log('refresh cache'), 60_000);
t.unref();                         // this timer no longer keeps the process alive
console.log('script done; active resources:', process.getActiveResourcesInfo());
