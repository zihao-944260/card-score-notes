# 意见反馈功能

本文档记录 `codex/feedback-email` 分支上的意见反馈功能。该分支已推送到远程，当前未合并到 `main`。

## 分支和提交

- 分支：`codex/feedback-email`
- 远程地址：`origin/codex/feedback-email`
- 主要提交：
  - `0116fd9d` 增加意见反馈接口和邮件通知队列
  - `e63c070c` 增加标题、反馈类型、图片上传和邮件附件
  - `080173ee` 增加每个用户每天一篇反馈的限制

## 用户端功能

入口位于「我的」页面的「意见反馈」。页面包含以下内容：

- 标题，一句话描述，最多 80 字
- 快捷类型：展示问题、逻辑问题、建议、其他
- 正文，最多 1000 字
- 图片上传，最多 3 张，每张不超过 2 MB
- 图片预览和移除
- 提交成功状态页

反馈页沿用项目现有的自定义导航栏、圆角卡片、颜色变量和主按钮样式。

## 提交规则

接口为 `POST /api/feedback`，需要登录后的 JWT。

- 每个用户每天最多提交一篇意见反馈
- 超过限制时返回 HTTP 429，并提示「每天只能提交一篇意见反馈，请明天再试」
- 前端未静默处理该请求，接口错误会通过现有请求封装显示 Toast
- 请求失败时不会显示成功状态，用户可以修改后重新提交
- `clientToken` 用于避免重复提交

每日限制按后端服务所在时区的当天零点计算。当前实现适用于单体服务和小规模使用。

## 图片保存方式

小程序提交前把临时图片读取为 Base64，后端会再次检查：

- 最多 3 张
- 每张最多 2 MB
- JPG、PNG、GIF、WebP 文件头

图片二进制保存到 MySQL 的 `FeedbackImage` 表，和 `Feedback` 记录通过 `feedbackId` 关联，保存上传顺序和图片格式。图片不会保存到服务器文件夹，也不会生成公网图片地址。

相关迁移：

- `server/prisma/migrations/20261208000000_add_feedback_details/migration.sql`

基础反馈表迁移为：

- `server/prisma/migrations/20261208000000_add_feedback/migration.sql`

## 邮件通知

后端启动时会启动反馈邮件队列。待发送反馈会从数据库读取，正文和图片作为一封邮件发送。发送成功后记录 `notifiedAt`，失败时使用递增间隔重试。

在 `server/.env` 中配置：

```dotenv
SMTP_HOST=smtp.qq.com
SMTP_PORT=465
SMTP_USER=发件邮箱
SMTP_PASS=邮箱 SMTP 授权码
FEEDBACK_MAIL_TO=收件邮箱
```

`SMTP_FROM` 可选，未填写时使用 `SMTP_USER`。QQ、163 等邮箱通常需要开启 SMTP 并使用授权码，不能直接填写网页登录密码。完整占位配置见 [server/.env.example](../server/.env.example)。

未配置 SMTP 时，反馈仍会保存到数据库，后端会输出「邮箱未配置，反馈将保留待发送」。配置完成并重启服务后，历史待发送反馈会进入发送队列。

## 部署步骤

部署该分支时需要：

1. 部署前端和后端代码。
2. 执行两条反馈相关 Prisma 迁移，生产环境使用 `yarn prisma migrate deploy`。
3. 在后端环境变量中填写 SMTP 和收件邮箱配置。
4. 重启后端服务。
5. 确认微信小程序的请求合法域名允许反馈接口地址。
6. 确认反向代理允许约 9 MB 的 JSON 请求体，以容纳三张图片的 Base64 数据。

## 已完成验证

- 前端 `yarn type-check` 通过，存在项目原有的 `@dcloudio/uni-app-types` 插件警告
- 小程序 `yarn build:mp-weixin` 通过
- 后端 `yarn --cwd server build` 通过
- 后端现有 Vitest 测试通过
- 本地验证了登录校验、每日限制、重复提交、图片大小和数量限制、三张图片邮件附件及失败重试

## 当前注意事项

图片直接存 MySQL 会增加数据库和备份体积。反馈量增长后，可以迁移到对象存储，数据库只保留对象键和元数据，并增加反馈删除、图片过期和访问权限管理。
