import { spawnSync } from 'node:child_process'
import { resolve } from 'node:path'

const steps = [
  ['全仓 ESLint', '.', 'lint'],
  ['Vue 模板', '.', 'check:templates'],
  ['文档引用', '.', 'check:docrefs'],
  ['后台接口类型兼容', '.', 'check:contracts'],
  ['小程序类型', '.', 'type-check'],
  ['服务端类型', 'server', 'type-check'],
  ['后台类型', 'admin', 'type-check'],
  ['小程序测试', '.', 'test'],
  ['服务端测试', 'server', 'test'],
  ['后台测试', 'admin', 'test'],
]
if (process.argv.includes('--build')) {
  steps.push(
    ['小程序构建', '.', 'build:mp-weixin'],
    ['服务端构建', 'server', 'build'],
    ['后台构建', 'admin', 'build'],
  )
}

// 使用发起检查的包管理器，避免依赖平台特定的 shell 或全局命令。
const cli = process.env.npm_execpath
if (!cli) throw new Error('请从仓库根目录运行 yarn run check 或 npm run check')
const failures = []
console.log('常规检查不运行 MySQL 集成测试，单独运行方式见 docs/code-quality.md。')
for (const [index, [label, dir, script]] of steps.entries()) {
  console.log(`\n[${index + 1}/${steps.length}] ${label}  (${dir} · ${script})`)
  const result = spawnSync(process.execPath, [cli, 'run', script], {
    cwd: resolve(import.meta.dirname, '..', dir),
    stdio: 'inherit',
    env: { ...process.env, POT_INTEGRATION: '0', FEEDBACK_DB_TEST: '0' },
  })
  if (result.error) throw result.error
  if (result.signal) process.exit(1)
  if (result.status !== 0) failures.push(label)
}
if (failures.length) {
  console.error(`\n检查失败（${failures.length}/${steps.length}） ${failures.join('、')}`)
  process.exitCode = 1
} else {
  console.log(`\n全部 ${steps.length} 项检查通过。`)
}
