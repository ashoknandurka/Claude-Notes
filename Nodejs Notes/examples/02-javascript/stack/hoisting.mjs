// file: stack/hoisting.mjs
console.log(typeof declared);                  // function declarations are ready
console.log(v);                                // var exists, value undefined
try { console.log(l); } catch (e) { console.log(e.name + ':', e.message); }
function declared() {}
var v = 1;
let l = 2;
