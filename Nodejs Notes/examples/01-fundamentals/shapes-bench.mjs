// file: shapes-bench.mjs
const N = 2_000_000;
const sumPrices = (items) => {
  let total = 0;
  for (let i = 0; i < items.length; i++) total += items[i].price;
  return total;
};
const sumPrices2 = new Function('items', `
  let total = 0;
  for (let i = 0; i < items.length; i++) total += items[i].price;
  return total;`);

const sameShape = Array.from({ length: N }, (_, i) => ({ id: i, price: 1 }));
const manyShapes = Array.from({ length: N }, (_, i) => {
  const o = { id: i };
  o['extra' + (i % 10)] = true;          // 10 different shapes
  o.price = 1;
  return o;
});

const time = (label, fn) => {
  fn(); fn(); fn();                       // warm up so the JIT can work
  const t = performance.now();
  fn();
  console.log(label, (performance.now() - t).toFixed(1), 'ms');
};
time('one shape :', () => sumPrices(sameShape));
time('ten shapes:', () => sumPrices2(manyShapes));
