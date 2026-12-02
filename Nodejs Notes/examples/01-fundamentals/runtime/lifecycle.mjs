// file: runtime/lifecycle.mjs
console.log('1 module code starts');
process.on('beforeExit', () => console.log('4 beforeExit: the event loop is empty'));
process.on('exit', (code) => console.log('5 exit with code', code));
setTimeout(() => console.log('3 timer callback'), 20);
console.log('2 module code ends, timer keeps the process alive');
