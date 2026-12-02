// file: eslint.config.js
// ESLint 10 "flat config": an array of configuration objects, applied in order.
import js from '@eslint/js';
import n from 'eslint-plugin-n';
import globals from 'globals';

export default [
  { ignores: ['node_modules/', 'coverage/', 'reports/', '.stryker-tmp/'] },
  js.configs.recommended, // rules that catch real bugs
  n.configs['flat/recommended-module'], // Node.js: deprecated APIs, missing imports, engines
  {
    languageOptions: { ecmaVersion: 'latest', sourceType: 'module', globals: globals.node },
    rules: {
      eqeqeq: ['error', 'always'],
      'no-await-in-loop': 'warn', // often unintentional sequential work (2.7)
      // Tried and removed: 'require-await' and 'no-promise-executor-return' reported 16 problems in correct code
      // (async fakes, `new Promise((r) => server.listen(0, r))`) and no real bug. A rule must earn its place.
      'no-return-assign': 'error',
      'no-self-compare': 'error',
      'prefer-const': 'error',
      'no-unused-vars': ['error', { argsIgnorePattern: '^_' }],
      'n/no-sync': 'warn', // *Sync calls block the event loop (3.5)
      'n/no-process-exit': 'off', // our server decides how to exit (9.10)
      'n/no-unpublished-import': 'off', // tests import devDependencies
    },
  },
];
