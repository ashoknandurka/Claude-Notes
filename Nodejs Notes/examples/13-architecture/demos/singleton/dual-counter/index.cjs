// The CommonJS build. Module-level state: one counter per loaded copy of this file.
let count = 0;
exports.next = () => ++count;
exports.build = 'cjs';
