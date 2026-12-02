// file: src/seed.js
export const products = [
  { id: 'kb-1', name: 'Mechanical keyboard', priceCents: 8_999, weightGrams: 1_200, stock: 10 },
  { id: 'dock-1', name: 'USB-C dock', priceCents: 12_999, weightGrams: 400, stock: 5 },
  { id: 'cable-1', name: 'USB-C cable', priceCents: 1_299, weightGrams: 50, stock: 100 },
];

export async function seed(catalog) {
  for (const p of products) await catalog.addProduct(p);
}
