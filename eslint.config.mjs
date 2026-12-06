import js from '@eslint/js'
import ts from 'typescript-eslint'
import vue from 'eslint-plugin-vue'
import globals from 'globals'
import prettier from 'eslint-config-prettier/flat'

export default [
  {
    ignores: [
      '**/node_modules/**',
      '**/dist/**',
      '.husky/_/**',
      '.image-originals/**',
      'design/**',
    ],
  },
  js.configs.recommended,
  ...ts.configs.recommended,
  ...vue.configs['flat/recommended'],
  {
    files: ['**/*.{js,cjs,mjs,ts,vue}'],
    languageOptions: { globals: { ...globals.node } },
  },
  {
    files: ['src/**/*.{js,ts,vue}'],
    languageOptions: {
      globals: {
        ...globals.browser,
        getCurrentPages: 'readonly',
        Component: 'readonly',
        uni: 'readonly',
        wx: 'readonly',
        UniApp: 'readonly',
        WechatMiniprogram: 'readonly',
      },
    },
  },
  {
    files: ['**/*.vue'],
    languageOptions: { parserOptions: { parser: ts.parser, extraFileExtensions: ['.vue'] } },
    rules: { 'vue/multi-word-component-names': 'off', 'no-irregular-whitespace': 'off' },
  },
  {
    files: ['**/*.{ts,vue}'],
    rules: {
      '@typescript-eslint/no-explicit-any': 'off',
      '@typescript-eslint/no-unused-vars': [
        'error',
        { argsIgnorePattern: '^_', varsIgnorePattern: '^_', caughtErrors: 'none' },
      ],
    },
  },
  { files: ['**/*.cjs'], rules: { '@typescript-eslint/no-require-imports': 'off' } },
  { files: ['src/env.d.ts'], rules: { '@typescript-eslint/no-empty-object-type': 'off' } },
  prettier,
]
