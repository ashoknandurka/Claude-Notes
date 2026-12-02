// file: vitest.config.js
import { defineConfig } from 'vitest/config';
export default defineConfig({
  test: {
    include: ['test/vitest/**/*.test.js'],
    coverage: { provider: 'v8', include: ['src/**'], reporter: ['text'] },
  },
});
