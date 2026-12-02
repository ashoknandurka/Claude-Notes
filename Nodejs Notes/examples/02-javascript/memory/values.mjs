// file: memory/values.mjs
const a = { qty: 1 };
const b = a;                                   // copies the reference
const shallow = { ...a, tags: ['x'] };
const copy = { ...shallow };                   // tags is still shared
const deep = structuredClone(shallow);
b.qty = 5; copy.tags.push('y');
console.log(a.qty, shallow.tags, deep.tags);
