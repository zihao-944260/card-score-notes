import { globSync, readFileSync } from 'node:fs'
import { createRequire } from 'node:module'

let count = 0
let failed = 0
for (const project of ['.', 'admin']) {
  const require = createRequire(new URL(`../${project}/package.json`, import.meta.url))
  const { parse, compileTemplate } = require('vue/compiler-sfc')
  const files = globSync('src/**/*.vue', { cwd: project })
  if (!files.length) throw new Error(`${project}/src 未找到 Vue 文件`)
  for (const file of files.sort()) {
    const filename = project === '.' ? file : `admin/${file}`
    const { descriptor, errors } = parse(readFileSync(filename, 'utf8'), { filename })
    const template = descriptor.template
    let offset = 0
    if (!errors.length && template) {
      offset = template.loc.start.line - 1
      count++
      const lang = descriptor.scriptSetup?.lang ?? descriptor.script?.lang
      const result = compileTemplate({
        filename,
        id: filename,
        source: template.content,
        compilerOptions: { expressionPlugins: lang === 'ts' ? ['typescript'] : [] },
      })
      errors.push(...result.errors)
    }
    for (const error of errors) {
      const line = error.loc?.start.line ?? 1
      console.error(`${filename}:${line + offset} ${error.message ?? error}`)
      failed++
    }
  }
}
console.log(`已编译 ${count} 个 Vue 模板，${failed} 个错误。`)
if (failed) process.exitCode = 1
