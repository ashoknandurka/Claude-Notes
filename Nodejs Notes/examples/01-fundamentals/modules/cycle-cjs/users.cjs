// file: modules/cycle-cjs/users.cjs
const { createOrder } = require('./orders.cjs');   // orders.cjs has not finished yet
console.log('inside users.cjs, createOrder is', createOrder);
module.exports = { findUser: () => 'Asha' };
