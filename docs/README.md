# 打牌记账 · 项目文档

初次了解项目，可以先读[产品功能](miniapp/产品功能.md)，再看[系统技术方案](技术方案.md)。文档中的代码路径和命令默认以仓库根目录为起点。

## 小程序

源码在 [src/](../src/)，交互原型在 [design/](../design/index.html)。

- [产品功能](miniapp/产品功能.md) — 开房、进房、记分、结算与战绩
- [服务端与局域网双模式技术方案](miniapp/服务端与局域网双模式技术方案.md) — 设计草案，包含待验证的通信方案
- [结算开场动画](miniapp/settlement-animation.md) — 播放条件、生命周期与验证
- [意见反馈入口与表单](server/feedback.md#用户端功能) — 与后端共用一份功能说明
- 早期调研包括 [Skyline 真机待验证项](miniapp/spikes/skyline-untested.md)和[语音播报方案](miniapp/spikes/voice-broadcast.md)

## 后端

源码在 [server/src/](../server/src/)，数据模型见 [Prisma schema](../server/prisma/schema.prisma)。

- [账本与接口](server/账本与接口.md) — 流水、撤回、底池、结算与 HTTP 路由
- [意见反馈](server/feedback.md) — 提交限制、图片存储、邮件配置与部署
- [WSS 域名与证书调研](server/spikes/wss-whitelist.md) — 小程序连接后端的网络配置

## 管理后台

管理界面在 [admin/](../admin/)，管理接口由后端提供。

- [后台管理系统技术方案](admin/后台管理系统技术方案.md) — 页面、权限、数据口径与接口设计
- [后台部署说明](admin/后台部署说明.md) — 构建、反向代理与访问配置

## 跨项目

- [系统技术方案](技术方案.md) — 系统组成、房间模式、实时同步与接口环境
- [架构评估与演进建议](架构评估与演进建议.md) — 已完成的改造、八项待办、复现步骤和回归计划
- [代码规范与提交](code-quality.md) — 依赖安装、检查命令与 Git 提交流程
