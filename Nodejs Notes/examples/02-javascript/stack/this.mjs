// file: stack/this.mjs
class Cart {
  items = ['Keyboard'];
  count() { return this.items.length; }
  countArrow = () => this.items.length;
}
const cart = new Cart();
console.log('called on the object:', cart.count());
const { count, countArrow } = cart;
try { count(); } catch (e) { console.log('detached method  :', e.message); }
console.log('detached arrow   :', countArrow());
console.log('bound method     :', cart.count.bind(cart)());
