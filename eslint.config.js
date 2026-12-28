import js from '@eslint/js';
import globals from 'globals';
import reactHooks from 'eslint-plugin-react-hooks';
import reactRefresh from 'eslint-plugin-react-refresh';
import tseslint from 'typescript-eslint';

export default tseslint.config(
  {
    ignores: [
      'dist',
      'dist-demo',
      'www',
      'public/mockServiceWorker.js',
      'src/api/schema.d.ts',
      'coverage',
      'playwright-report',
      'test-results',
    ],
  },
  {
    extends: [js.configs.recommended, ...tseslint.configs.recommended],
    files: ['**/*.{ts,tsx,mjs}'],
    languageOptions: { ecmaVersion: 2022, globals: { ...globals.browser, ...globals.node } },
    plugins: { 'react-hooks': reactHooks, 'react-refresh': reactRefresh },
    rules: {
      ...reactHooks.configs.recommended.rules,
      'react-refresh/only-export-components': ['warn', { allowConstantExport: true }],
      '@typescript-eslint/no-unused-vars': [
        'error',
        {
          argsIgnorePattern: '^_',
          varsIgnorePattern: '^_',
          ignoreRestSiblings: true,
          destructuredArrayIgnorePattern: '^_',
        },
      ],
    },
  },
  {
    // A request belongs to the sign-in it is made in (src/stores/signIn.ts): a bare fetch would outlive
    // it, and its answer would reach the next account's session. The sign-in's own requests are bare.
    files: ['src/**/*.{ts,tsx}'],
    ignores: ['src/**/__tests__/**', 'src/mocks/**', 'src/stores/signIn.ts', 'src/stores/session.ts'],
    rules: {
      'no-restricted-globals': [
        'error',
        { name: 'fetch', message: 'Use currentSignIn().fetch (src/stores/signIn.ts).' },
      ],
    },
  },
  {
    // Route tables and page modules legitimately export helpers next to components.
    files: ['src/routes.tsx', 'src/features/**/*Page.tsx', 'src/components/**/*.tsx'],
    rules: { 'react-refresh/only-export-components': 'off' },
  },
);
