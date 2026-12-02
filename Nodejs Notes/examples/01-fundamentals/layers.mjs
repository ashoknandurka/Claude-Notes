// file: layers.mjs
const { node, v8, uv, openssl, zlib, llhttp, ares, undici, modules } = process.versions;
console.log({ node, v8, uv, openssl, zlib, llhttp, ares, undici, modules });
console.log(process.platform, process.arch);
