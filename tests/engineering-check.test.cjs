const { test } = require('node:test')
const assert = require('node:assert/strict')
const { spawnSync } = require('node:child_process')
const { mkdtempSync, mkdirSync, writeFileSync, rmSync } = require('node:fs')
const { tmpdir } = require('node:os')
const { join } = require('node:path')

function fixture(t) {
  const cwd = mkdtempSync(join(tmpdir(), 'card-check-'))
  t.after(() => rmSync(cwd, { recursive: true, force: true }))
  return cwd
}

function run(cwd, script, env = {}) {
  const result = spawnSync(process.execPath, [join(__dirname, '../scripts', script)], {
    cwd,
    encoding: 'utf8',
    env: { ...process.env, ...env },
  })
  if (result.error) throw result.error
  return result
}

test('模板检查能定位后台模板错误，同时允许无模板的 App.vue', (t) => {
  const cwd = fixture(t)
  mkdirSync(join(cwd, 'src'))
  mkdirSync(join(cwd, 'admin/src'), { recursive: true })
  writeFileSync(join(cwd, 'src/App.vue'), '<script>export default {}</script>')
  const file = join(cwd, 'admin/src/Card.vue')
  writeFileSync(file, '<template>\n<div v-if>未填条件</div>\n</template>')
  const error = run(cwd, 'check-templates.mjs')
  assert.equal(error.status, 1)
  assert.match(error.stderr, /Card.vue:2 /)
  writeFileSync(file, '<template><div v-if="ok">正常</div></template>')
  assert.equal(run(cwd, 'check-templates.mjs').status, 0)
})

test('文档检查识别相对路径、中文标题、坏链接，并忽略代码示例与外链', (t) => {
  const cwd = fixture(t)
  mkdirSync(join(cwd, 'docs'))
  writeFileSync(join(cwd, 'docs/说明.md'), '## 我的房间')
  const file = join(cwd, 'docs/index.md')
  const good =
    '[入口](说明.md#我的房间) [外链](https://example.com)\n~~~md\n[示例](missing.md)\n~~~\n'
  writeFileSync(file, good)
  assert.equal(run(cwd, 'check-docrefs.mjs').status, 0)
  writeFileSync(file, good + '![图](lost.png) [章节](说明.md#不存在)')
  const error = run(cwd, 'check-docrefs.mjs')
  assert.equal(error.status, 1)
  assert.match(error.stderr, /index.md:5 .*lost.png/)
  assert.match(error.stderr, /标题锚点不存在/)
})

test('统一检查汇总多项失败并返回非零状态，隔离外部数据库测试开关', (t) => {
  const cwd = fixture(t)
  const cli = join(cwd, 'fake-cli.cjs')
  writeFileSync(
    cli,
    `
    if(process.env.POT_INTEGRATION !== '0' || process.env.FEEDBACK_DB_TEST !== '0') process.exit(2)
    if(['lint','check:docrefs'].includes(process.argv[3])) process.exit(1)
  `,
  )
  const result = run(cwd, 'check.mjs', {
    npm_execpath: cli,
    POT_INTEGRATION: '1',
    FEEDBACK_DB_TEST: '1',
  })
  assert.equal(result.status, 1)
  assert.match(result.stderr, /检查失败（2\/9）.*ESLint.*文档引用/)
  assert.match(result.stdout, /后台测试/)
})
