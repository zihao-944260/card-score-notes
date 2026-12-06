const { spawnSync } = require('node:child_process')
const result = spawnSync(
  process.execPath,
  [require.resolve('commitizen/bin/git-cz'), ...process.argv.slice(2)],
  {
    stdio: 'inherit',
    env: { ...process.env, CZ_INTERACTIVE: '1' },
  },
)
process.exit(result.status ?? 1)
