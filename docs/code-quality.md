# 代码规范与提交

使用 Node.js 22.22.1 或更高的 22.x 版本，以及 Yarn Classic 1.22.21。
根目录和 server 各自维护 yarn.lock，使用 Yarn 安装依赖。admin 单独维护 package-lock.json，使用 npm ci 安装。

```sh
yarn install --frozen-lockfile
yarn --cwd server install --frozen-lockfile
npm --prefix admin ci
```

根目录安装会通过 prepare 自动启用 Husky；生产环境或不包含 Git 的构建目录可设置 HUSKY=0。
仅安装 server 依赖可运行服务；运行统一检查前需安装三端依赖。

## 日常检查

在仓库根目录执行 `yarn run check` 或 `npm run check`。Yarn Classic 的 `yarn check` 是内置命令，运行项目脚本时需保留 `run`。

| 命令                       | 范围                                                                               |
| -------------------------- | ---------------------------------------------------------------------------------- |
| `yarn run check`           | 全仓 ESLint、Vue 模板、文档引用、后台接口类型兼容、三端类型检查和三端常规测试      |
| `yarn run check:build`     | 完成上述检查，另运行微信小程序、服务端及后台构建，更新各端 dist 产物               |
| `yarn run check:contracts` | 双向校验服务端与管理端声明的后台响应类型，包含可选字段、可空类型及分页结果         |
| `yarn run check:templates` | 用各端的 Vue 编译器检查 src 和 admin/src 的单文件组件模板                          |
| `yarn run check:docrefs`   | 检查 docs 内 Markdown 的本地链接、图片、引用定义和文档标题锚点，跳过外链与代码示例 |
| `yarn test`                | 运行根目录 tests 下全部 *.test.cjs，包含小程序回归和工程脚本自测                   |
| `yarn test:settlement`     | 只运行结算相关测试                                                                 |

统一检查会继续运行其余步骤，最后列出失败项并返回非零退出码。按步骤标题中的目录和脚本名可以单独复查，例如 `yarn --cwd server type-check`、`npm --prefix admin test`。格式检查用 `yarn format:check`，自动修复用 `yarn lint:fix` 或 `yarn format`。

[后台契约检查](../scripts/check-contracts.mjs)会枚举两个契约文件导出的类型。新增或修改响应时，同时更新 [server](../server/src/admin/contracts.ts) 和 [admin](../admin/src/types/admin-api.ts)。检查仅比较 TypeScript 声明，实际 HTTP 数据由路由测试验证。

[双模式业务用例](../server/src/ledger/dualModeCases.json)用从 0 开始的座位下标标识参与人，0 为房主。普通检查运行局域网场景和服务端转账算法校验。服务端完整记分、入房和结算流程在 MySQL 集成测试中运行。

### 数据库集成测试

两个统一入口都关闭 MySQL 集成测试开关，服务端输出的 skipped 包含房间账本和反馈测试。要运行这两组测试，先把 `DATABASE_URL` 指向已完成迁移的独立本机 MySQL 测试库，再从根目录执行以下命令。测试会写入并清理测试数据。

```sh
POT_INTEGRATION=1 FEEDBACK_DB_TEST=1 yarn --cwd server test
```

### 代码规范

ESLint 检查代码问题，Prettier 统一 2 空格、单引号、无分号、100 字符行宽及 LF 换行。
Vue 页面允许单词名称；历史代码中的 any 暂不禁止，类型检查仍独立执行。
设计原型、构建产物、依赖及生成文件不进入代码检查范围。
VS Code 可安装项目推荐的 ESLint、Prettier、Vue 扩展，保存时自动格式化并修复。

## 提交

先用 git add 选择本次提交的文件，然后运行：

```sh
yarn commit
```

普通交互终端中直接运行 git commit 也会进入中文问答。提供 -m 信息、合并、变基和没有交互终端的客户端不启动问答，但仍校验提交信息。
直接 git commit 完成问答后，Git 可能继续打开提交编辑器供确认；yarn commit 可直接完成提交。

取消交互不会创建提交；yarn commit 使用独立标记防止重复问答。

提交信息格式为 type(scope): 描述，scope 可省略，描述支持中文，例如：

```text
feat(room): 增加房间分享功能
fix(home): 修复加入房间弹窗位置
chore(tooling): 接入代码规范和提交检查
```

类型包括 feat、fix、refactor、perf、style、docs、test、build、ci、chore、revert。
范围可选 home、room、stats、mine、server、shared、tooling，也可自定义。

pre-commit 仅对暂存文件运行 ESLint 自动修复和 Prettier；lint-staged 负责处理部分暂存和恢复失败任务。
commit-msg 通过 commitlint 校验信息。无法自动修复的 lint 错误或无效信息会阻止提交。
若格式化与未暂存的相邻修改冲突，提交会中止并恢复原始内容；整理暂存范围后重试。

完整类型检查、测试和构建通过上述命令单独执行。本地 hooks 可以被绕过，不能替代 CI。
