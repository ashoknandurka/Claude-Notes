// file: stack/trace.mjs
function checkout() { priceCart(); }
function priceCart() { applyTax(); }
function applyTax() { throw new Error('no tax rate for region'); }
try { checkout(); } catch (e) { console.log(e.stack.split('\n').slice(0, 4).join('\n')); }
