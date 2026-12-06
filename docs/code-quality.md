# 代码规范与提交

使用 Node.js 22.22.1 或更高的 22.x 版本，以及 Yarn Classic 1.22.21。
根目录和 server 各自维护 yarn.lock，禁止混用 npm 安装依赖。

```sh
yarn install --frozen-lockfile
yarn --cwd server install --frozen-lockfile
```

根目录安装会通过 prepare 自动启用 Husky；生产环境或不包含 Git 的构建目录可设置 HUSKY=0。
仅安装 server 依赖可运行服务；开发时需安装根目录依赖以使用统一代码检查。

## 日常检查

```sh
yarn lint
yarn lint:fix
yarn format
yarn format:check
yarn type-check
yarn --cwd server type-check
yarn --cwd server test
yarn build:mp-weixin
```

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
