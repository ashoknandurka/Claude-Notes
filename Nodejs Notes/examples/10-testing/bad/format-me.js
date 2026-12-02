// file: bad/format-me.js
export const price={amount:4999,currency:"INR"}
export function total( items ){return items.reduce((s,i)=>s+i.priceInCents*i.quantity,0)}
