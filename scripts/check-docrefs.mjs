import { existsSync, globSync, readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'

// 检查 docs 中的行内链接、图片和引用定义。保留原行号，忽略示例代码。
function linesOf(file) {
  let fence
  return readFileSync(file, 'utf8')
    .split(/\r?\n/)
    .map((line) => {
      const marker = line.match(/^ {0,3}(`{3,}|~{3,})/)?.[1]
      if (fence) {
        if (marker?.startsWith(fence) && line.trim() === marker) fence = undefined
        return ''
      }
      if (marker) {
        fence = marker
        return ''
      }
      return line
    })
}

const docs = globSync('docs/**/*.md').sort()
if (!docs.length) throw new Error('未找到 docs 下的 Markdown 文档')
const anchors = new Map()
const links = []
for (const file of docs) {
  const ids = new Set()
  anchors.set(resolve(file), ids)
  for (const [index, line] of linesOf(file).entries()) {
    const heading = line.match(/^ {0,3}#{1,6}\s+(.+)/)?.[1]
    if (heading) {
      const slug = heading
        .trim()
        .toLowerCase()
        .replace(/[^\p{L}\p{N}_ -]/gu, '')
        .replace(/ /g, '-')
      let id = slug
      for (let n = 1; ids.has(id); n++) id = `${slug}-${n}`
      ids.add(id)
    }
    for (const match of line
      .replace(/(`+).+?\1/g, '')
      .matchAll(/(?:\]\(\s*|^ {0,3}\[[^\]]+\]:\s*)(?:<([^>]+)>|([^\s)]+))/g)) {
      const href = match[1] ?? match[2]
      if (!/^(?:[a-z][a-z0-9+.-]*:|\/\/)/i.test(href)) links.push({ file, line: index + 1, href })
    }
  }
}

let failed = 0
for (const { file, line, href } of links) {
  try {
    const [path, fragment] = href.split('#')
    const local = decodeURIComponent(path.split('?')[0])
    const target = local ? resolve(dirname(file), local) : resolve(file)
    if (!existsSync(target)) throw new Error('本地路径不存在')
    if (fragment && anchors.has(target) && !anchors.get(target).has(decodeURIComponent(fragment)))
      throw new Error('标题锚点不存在')
  } catch (error) {
    console.error(`${file}:${line} ${error.message} ${href}`)
    failed++
  }
}
console.log(`已检查 ${docs.length} 篇文档的 ${links.length} 个本地引用，${failed} 个错误。`)
if (failed) process.exitCode = 1
