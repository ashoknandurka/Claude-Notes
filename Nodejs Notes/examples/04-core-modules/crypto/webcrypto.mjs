// file: crypto/webcrypto.mjs
// The same standard API as in browsers and edge runtimes. All methods are async.
const { subtle } = globalThis.crypto;
const key = await subtle.generateKey({ name: 'HMAC', hash: 'SHA-256' }, true, ['sign', 'verify']);
const data = new TextEncoder().encode('order:42');
const sig = await subtle.sign('HMAC', key, data);
console.log('HMAC bytes:', sig.byteLength, '| verify:', await subtle.verify('HMAC', key, sig, data));
const digest = await subtle.digest('SHA-256', data);
console.log('digest:', Buffer.from(digest).toString('hex').slice(0, 16) + '...');
