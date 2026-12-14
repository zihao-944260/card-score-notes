import { resolve } from 'node:path'
import ts from 'typescript'

// 只在检查进程同时加载两侧的声明，不把服务端模块引入管理端构建。
const server = 'server/src/admin/contracts'
const client = 'admin/src/types/admin-api'
const options = {
  strict: true,
  exactOptionalPropertyTypes: true,
  noEmit: true,
  skipLibCheck: true,
  types: [],
  target: ts.ScriptTarget.ES2020,
  module: ts.ModuleKind.CommonJS,
}
const host = ts.createCompilerHost(options)
const files = [server, client].map((path) => resolve(path + '.ts'))
const program = ts.createProgram(files, options, host)
const checker = program.getTypeChecker()
const names = new Set()
for (const file of files) {
  const source = program.getSourceFile(file)
  const module = source && checker.getSymbolAtLocation(source)
  if (!module) throw new Error('找不到接口声明 ' + file)
  for (const symbol of checker.getExportsOfModule(module)) {
    const target = symbol.flags & ts.SymbolFlags.Alias ? checker.getAliasedSymbol(symbol) : symbol
    if (target.flags & ts.SymbolFlags.Type) names.add(symbol.name)
  }
}
if (!names.size) throw new Error('未发现后台接口类型')

const checks = [
  `import type * as Server from './${server}'`,
  `import type * as Client from './${client}'`,
  'type Fits<A extends B,B> = A',
  // 双向可赋值仍可能漏掉新增的可选字段或 any，额外检查完整类型。
  'type Same<A,B> = (<T>()=>T extends A?1:2) extends (<T>()=>T extends B?1:2) ? true : false',
  'type Assert<T extends true> = T',
]
for (const name of [...names].sort()) {
  const type = name === 'ListResult' ? 'ListResult<{id:string}>' : name
  checks.push(
    `type ${name}_to_client = Fits<Server.${type},Client.${type}>`,
    `type ${name}_to_server = Fits<Client.${type},Server.${type}>`,
    `type ${name}_exact = Assert<Same<Server.${type},Client.${type}>>`,
  )
}
const virtual = resolve('__admin_contracts__.ts')
const read = host.readFile
host.readFile = (file) => (file === virtual ? checks.join('\n') : read(file))
const verify = ts.createProgram([virtual], options, host)
const errors = ts.getPreEmitDiagnostics(verify)
if (errors.length) {
  console.error(ts.formatDiagnosticsWithColorAndContext(errors, host))
  process.exitCode = 1
} else console.log(`已双向检查 ${names.size} 个后台接口类型。`)
