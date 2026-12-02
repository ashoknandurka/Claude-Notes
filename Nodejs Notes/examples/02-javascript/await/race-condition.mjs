// file: await/race-condition.mjs
import { setTimeout as sleep } from 'node:timers/promises';
let stock = 1;
const readStock = async () => { await sleep(5); return stock; };
const writeStock = async (n) => { await sleep(5); stock = n; };

async function buy(user) {
  const current = await readStock();
  if (current < 1) return `${user}: sold out`;
  await writeStock(current - 1);               // the other request ran in between
  return `${user}: bought`;
}
console.log(await Promise.all([buy('Asha'), buy('Ravi')]), 'stock', stock);
