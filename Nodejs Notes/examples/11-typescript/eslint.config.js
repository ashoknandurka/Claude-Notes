// file: eslint.config.js
// Type-aware linting: rules that use the TypeScript type checker (needs the TypeScript JavaScript API, so TypeScript 6).
import js from '@eslint/js';
import tseslint from 'typescript-eslint';

export default tseslint.config(
  { ignores: ['dist/', 'node_modules/', 'test/types.check.ts'] },   // that file contains deliberate type errors
  js.configs.recommended,
  ...tseslint.configs.recommendedTypeChecked,
  {
    languageOptions: { parserOptions: { projectService: { allowDefaultProject: ['bad/*.ts', 'eslint.config.js'] }, tsconfigRootDir: import.meta.dirname } },
    rules: {
      '@typescript-eslint/no-floating-promises': ['error', {     // a promise neither awaited nor handled
        // node:test's test() and describe() return promises that the runner handles: not floating.
        allowForKnownSafeCalls: [{ from: 'package', package: 'node:test', name: ['test', 'describe', 'it', 'suite'] }],
      }],
      '@typescript-eslint/no-misused-promises': 'error',         // a promise where a boolean or a void callback is expected
      '@typescript-eslint/consistent-type-imports': 'error',     // import type { ... } (verbatimModuleSyntax)
      '@typescript-eslint/no-unused-vars': ['error', { argsIgnorePattern: '^_' }],
      // Reported only correct code here (async fakes and repositories without await), as in chapter 10.
      '@typescript-eslint/require-await': 'off',
    },
  },
  { files: ['**/*.js'], extends: [tseslint.configs.disableTypeChecked] },
);
