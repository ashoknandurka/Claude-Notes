// file: memory/lru.mjs
export class LruCache {
  #map = new Map();                            // a Map remembers insertion order
  constructor(max, ttlMs, now = Date.now) {
    if (!Number.isInteger(max) || max < 1) throw new RangeError('max must be a positive integer');
    this.max = max; this.ttlMs = ttlMs; this.now = now;
  }
  get size() { return this.#map.size; }
  get(key) {
    const hit = this.#map.get(key);
    if (!hit) return undefined;
    this.#map.delete(key);
    if (hit.expires <= this.now()) return undefined;
    this.#map.set(key, hit);                   // move to the newest position
    return hit.value;
  }
  set(key, value) {
    this.#map.delete(key);
    if (this.#map.size >= this.max) this.#map.delete(this.#map.keys().next().value);
    this.#map.set(key, { value, expires: this.now() + this.ttlMs });
  }
}
