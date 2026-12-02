// file: hidden-classes.cjs   run: node --allow-natives-syntax hidden-classes.cjs
const a = { id: 1, price: 10 };
const b = { id: 2, price: 20 };
const c = { price: 30, id: 3 };          // same keys, different order
const d = { id: 4, price: 40 };
d.discount = 5;                           // key added later

console.log('a and b share a shape:', %HaveSameMap(a, b));
console.log('a and c share a shape:', %HaveSameMap(a, c));
console.log('a and d share a shape:', %HaveSameMap(a, d));
