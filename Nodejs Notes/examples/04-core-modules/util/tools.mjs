// file: util/tools.mjs
import util from 'node:util';

const order = { id: 1, customer: { name: 'Asha', address: { city: 'Pune', geo: { lat: 18.5 } } }, items: [1, 2, 3] };
console.log(order);                                                       // depth 2 by default
console.log(util.inspect(order, { depth: null, compact: true, breakLength: 120 }));
console.log(util.format('%s ordered %d items: %j', 'Asha', 3, { sku: 'KB-1' }));

class Secret { constructor(v) { this.v = v; } [util.inspect.custom]() { return 'Secret(***)'; } }
console.log({ apiKey: new Secret('sk_live_123') });

console.log('deep equal:', util.isDeepStrictEqual({ a: [1, { b: 2 }] }, { a: [1, { b: 2 }] }));
console.log('types:', util.types.isPromise(Promise.resolve()), util.types.isDate(new Date()), util.types.isNativeError(new TypeError()));

const oldApi = util.deprecate(() => 'ok', 'oldApi() is deprecated, use newApi()', 'DEP_SHOP_001');
process.on('warning', (w) => console.log('warning:', w.code, w.message));
oldApi(); oldApi();                                                       // warns once
console.log(new util.MIMEType('text/csv; charset=utf-8').essence);
console.log(util.parseEnv('PORT=4000\n# comment\nNAME="My Shop"'));
await new Promise((r) => setTimeout(r, 5));
