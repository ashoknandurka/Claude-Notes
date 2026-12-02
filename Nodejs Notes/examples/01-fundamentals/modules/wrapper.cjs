// file: modules/wrapper.cjs
console.log('arguments passed to this module:', arguments.length);
console.log(typeof exports, typeof require, typeof module, typeof __filename, typeof __dirname);
console.log('exports === module.exports:', exports === module.exports);
console.log('this === module.exports:', this === module.exports);
