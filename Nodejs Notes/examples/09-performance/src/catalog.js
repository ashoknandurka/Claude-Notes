// file: src/catalog.js
// 20,000 products in memory, and two implementations of the same search.
export function createCatalog(size = 20_000) {
  const words = ['Wireless', 'Gaming', 'Ergonomic', 'Compact', 'Mechanical', 'USB-C', 'Bluetooth', 'Silent', 'RGB', 'Portable'];
  const kinds = ['Keyboard', 'Mouse', 'Headset', 'Monitor', 'Webcam', 'Speaker', 'Microphone', 'Dock', 'Charger', 'Cable'];
  return Array.from({ length: size }, (_, i) => ({
    id: i + 1,
    name: `${words[i % 10]} ${words[(i * 7) % 10]} ${kinds[(i * 3) % 10]} ${i}`,
    priceInCents: (i * 7919) % 50_000,
    rating: ((i * 31) % 50) / 10,
  }));
}

// Version 1: written quickly. Correct, but slow.
export function searchSlow(products, q, limit = 20) {
  return products
    .filter((p) => new RegExp(q, 'i').test(p.name))                 // a new RegExp per product, per request
    .map((p) => ({ ...p, score: p.rating * 10 - p.priceInCents / 10_000 }))
    .sort((a, b) => b.score - a.score)                              // sorts every match, to keep 20
    .slice(0, limit);
}

// Version 2: the same results, after profiling.
export function createFastSearch(products) {
  const index = products.map((p) => ({ product: p, name: p.name.toLowerCase(), score: p.rating * 10 - p.priceInCents / 10_000 }));
  index.sort((a, b) => b.score - a.score);                          // sorted once, at startup
  return (q, limit = 20) => {
    const needle = q.toLowerCase();
    const out = [];
    for (const entry of index) {                                    // already in score order: stop after `limit` matches
      if (entry.name.includes(needle)) out.push({ ...entry.product, score: entry.score });
      if (out.length === limit) break;
    }
    return out;
  };
}
