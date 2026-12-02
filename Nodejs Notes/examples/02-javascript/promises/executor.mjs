// file: promises/executor.mjs
console.log('1 before');
const p = new Promise((resolve, reject) => {
  console.log('2 executor runs immediately');
  resolve('first');
  resolve('second');                           // ignored
  reject(new Error('also ignored'));
});
p.then((v) => console.log('4 then:', v));
console.log('3 after');
