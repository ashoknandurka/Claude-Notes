// file: modules/cycle-cjs/orders.cjs
const users = require('./users.cjs');
module.exports = { createOrder: () => 'order for ' + users.findUser() };
