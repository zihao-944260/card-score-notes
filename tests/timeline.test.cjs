const { test } = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const vm = require('node:vm')
const ts = require('typescript')
const source = fs.readFileSync('src/data/timeline.ts', 'utf8')
const timeline = {}
const js = ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.CommonJS },
}).outputText
vm.runInNewContext(js, { exports: timeline })
const releases = Array.from(timeline.timelineVersions)

test('时间线与版本文档的版本号、标题和顺序一致', () => {
  const doc = fs.readFileSync('docs/版本时间线.md', 'utf8')
  const headings = doc.split('\n').filter((line) => line.startsWith('## '))
  assert.deepEqual(
    headings,
    releases.map((r) => '## ' + r.version + ' — ' + r.title),
  )
})

test('时间线按版本号降序排列且每个版本都有详情和有效图标', () => {
  assert.ok(releases.length)
  for (const [i, r] of releases.entries()) {
    assert.match(r.version, /^\d+\.\d+\.\d+$/)
    if (i)
      assert.ok(
        releases[i - 1].version.localeCompare(r.version, 'en', { numeric: true }) > 0,
        r.version,
      )
    assert.match(r.date, /^\d{4}\.(0[1-9]|1[0-2])$/)
    assert.ok(r.description.trim() && r.details.length, r.version)
    assert.ok(fs.existsSync('src/static/icons/' + (r.icon || 'spade-default') + '.svg'), r.version)
  }
})
