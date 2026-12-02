// file: bound/regex.mjs
const bad = /^(\w+\s?)+$/;
const good = /^\w+(\s\w+)*\s?$/;
const ms = (re, s) => { const t = performance.now(); re.test(s); return (performance.now() - t).toFixed(1); };
for (let i = 0; i < 50; i++) { bad.test('aaaaaaaaaaaa!'); good.test('aaaaaaaaaaaa!'); }   // warm up

for (const n of [22, 24, 26, 28]) {
  const input = 'a'.repeat(n) + '!';
  console.log(`${n} characters | bad ${ms(bad, input)} ms | good ${ms(good, input)} ms`);
}
