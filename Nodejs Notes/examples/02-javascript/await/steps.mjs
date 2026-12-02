// file: await/steps.mjs
async function f() {
  console.log('2 runs synchronously until the first await');
  await null;
  console.log('4 continuation is a microtask');
  return 'value';
}
console.log('1 before');
const p = f();
console.log('3 f() returned a promise:', p instanceof Promise);
console.log('5 resolved with', await p);
