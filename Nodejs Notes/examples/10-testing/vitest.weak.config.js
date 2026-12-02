// file: vitest.weak.config.js
import { defineConfig } from 'vitest/config';
export default defineConfig({
  test: {
    include: ['test/weak/**/*.test.js'],
    coverage: { provider: 'v8', include: ['src/pricing/**'], reporter: ['text'] },
  },
});
