// file: closures/counter.mjs
function createLimiter(max) {
  const hits = new Map();                      // private: reachable only through the closure
  return (ip) => {
    const n = (hits.get(ip) ?? 0) + 1;
    hits.set(ip, n);
    return n <= max;
  };
}
const login = createLimiter(2);
const signup = createLimiter(1);
console.log(login('10.0.0.1'), login('10.0.0.1'), login('10.0.0.1'));
console.log(signup('10.0.0.1'));               // separate state
