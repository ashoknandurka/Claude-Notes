// file: runtime/env.mjs
const { PORT, LOG_LEVEL } = process.env;
console.log({ PORT, typeofPort: typeof PORT, LOG_LEVEL });

process.env.DEBUG = false;         // stored as the string 'false'
console.log(typeof process.env.DEBUG, '| truthy:', Boolean(process.env.DEBUG));
