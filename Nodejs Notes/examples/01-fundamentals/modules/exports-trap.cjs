// file: modules/exports-trap.cjs
exports = { pay() {} };            // only rebinds the local variable
console.log('what require() would return:', module.exports);
