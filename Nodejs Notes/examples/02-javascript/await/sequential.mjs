// file: await/sequential.mjs
import { setTimeout as sleep } from 'node:timers/promises';
const getUser = () => sleep(100, 'user');
const getCart = () => sleep(100, 'cart');
const getOffers = () => sleep(100, 'offers');
const time = async (label, fn) => {
  const t = performance.now(); await fn();
  console.log(label, Math.round((performance.now() - t) / 10) * 10, 'ms');
};
await time('one after another:', async () => { await getUser(); await getCart(); await getOffers(); });
await time('together         :', () => Promise.all([getUser(), getCart(), getOffers()]));
