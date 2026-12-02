// file: modules/pkg/app.mjs
import { format } from 'price-utils';
import { addTax } from 'price-utils/tax';
console.log(format(addTax(10_000)));
await import('price-utils/internal/rates.js').catch((e) => console.log(e.code));
