export default {
  '**/*.{js,cjs,mjs,ts,vue}': [
    'eslint --fix --max-warnings=0 --no-warn-ignored',
    'prettier --write --ignore-unknown',
  ],
  '**/*.{json,jsonc,css,scss,md,yml,yaml,html}': 'prettier --write --ignore-unknown',
}
