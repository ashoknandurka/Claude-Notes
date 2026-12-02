// file: src/config/env.js
export function readPort(raw = '3000') {
  const port = Number(raw);
  // Number('') is 0, so a blank value must be rejected explicitly.
  if (raw.trim() === '' || !Number.isInteger(port) || port < 0 || port > 65535) {
    throw new Error(`PORT must be an integer from 0 to 65535, got "${raw}"`);
  }
  return port;
}

export const config = Object.freeze({
  port: readPort(process.env.PORT),
  nodeEnv: process.env.NODE_ENV ?? 'development',
});
