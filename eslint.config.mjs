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
  // 后台工程是浏览器应用：给 admin/src 注入 browser 全局；
  // TS/Vue 里由 TS 负责未定义标识符检查，关掉 no-undef（JS 保留 no-undef）
  { files: ['admin/**/*.{js,cjs,mjs}'], languageOptions: { globals: { ...globals.browser } } },
  {
    files: ['admin/**/*.{ts,vue}'],
    languageOptions: { globals: { ...globals.browser } },
    rules: { 'no-undef': 'off' },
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
