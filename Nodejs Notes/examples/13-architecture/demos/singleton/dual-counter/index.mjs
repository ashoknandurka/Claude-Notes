// The ESM build of the same package: same code, separate file, separate state.
let count = 0;
export const next = () => ++count;
export const build = 'esm';
