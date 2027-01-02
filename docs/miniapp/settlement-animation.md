# 结算开场动画

结算成功后，房主通过 HTTP 结果、其他在线成员通过 `round.settled` 事件进入对局明细页。页面先播放本人输赢动画，再显示结算内容。正积分为 WIN（暖金，4200ms），负积分为 LOSE（冷蓝，4300ms），0 分直接显示打平；缺少本人成绩不视为打平。

## 数据与生命周期

- `stores/card.ts` 内的 session-only gate 以 `[roomId, settlementId, openId]` 授予、消费一次播放资格。只有实时结算入口授予资格，历史/直接打开的 URL 不授予；返回、重复广播和重启不会重播。
- `pages/room/index.vue` 共用导航函数，避免 HTTP/WS 双跳转。HTTP 请求丢失但已收到成功广播时仍能查看结果；归档房间保留查看结果入口。
- `pages/stats/detail/index.vue` 的状态依次为 `preparing → playing → revealing → done`。第一帧遮挡内容，优先使用本次结算快照并锁定动画类型和分数，房间/历史/流水并行获取。末尾 10% 露出内容，动画层退场后销毁。
- `onHide` 结束动画，`onUnload` 清理定时器；隐藏时尚未完成的数据请求不会重新触发动画。图片失败、Worklet 不可用或超时都会放行结果页；数据失败显示重试入口。
- 数据加载过程中不显示默认 0 分；详情未就绪时显示加载提示，失败时显示重试提示。

## 播放器

`src/wxcomponents/settlement-animation/` 是微信原生 Skyline 组件，分别在对局明细页和开发快乐区的 `usingComponents` 注册。

- 输入：`outcome: win | lose`、`score: string`（项目 `formatScore` 的结果）。
- 输出：`reveal`（退场前挂载结算内容）、`finish`（完成/隐藏/资源失败/超时/不支持）。
- 一条 Worklet `shared` 进度由 `timing` 驱动，各节点通过 `applyAnimatedStyle` 读取原始关键帧的 transform / opacity。包括 CSS cubic-bezier 的反解，保留错峰、过冲、旋转和飞出轨迹，不在 JS 线程每帧 setData。
- 等待所有本地图片解码和样式绑定完成后启动。播放结束/隐藏时取消进度动画并清除绑定；组件与页面都有超时兜底。
- 按 352 × 602 设计画布在当前安全区域等比居中。微信自身的状态栏/胶囊仍由系统管理。

## 素材与配色

`design/settlement/win.html`、`lose.html` 保存用户确认的改色版效果稿，作为本次动画的来源；不参与小程序打包。

`src/static/settlement/` 存放透明 PNG 字母、牌面、飘带等素材以及 JPG 背景。艺术字体已栅格化，手机不依赖外部字体；分数字段保留原生文本。没有视频、GIF、远程字体或额外运行时依赖。

`win.js` / `lose.js` 是生成的尺寸、分层、配色和时间轴清单。请修改设计源再重新生成，不手动改生成文件。微信原生 JS 模块导出清单，避免在运行时 require JSON 配置文件。

生成工具：`scripts/build-settlement-assets.cjs`，开发环境需可解析 `playwright`、`sharp`；默认使用 macOS Chrome，可通过 `CHROME_PATH` 指定 Chromium。运行 `node scripts/build-settlement-assets.cjs`。字体栅格结果来自生成机器的设计稿字体；重新生成需检查字形与现有稿一致。常规构建直接使用已提交素材，无需安装这些生成工具。

## 验证

- `yarn test:settlement`：播放资格、输赢/缺失判断、资源就绪、播放/完成事件、后台/销毁/超时兜底、素材路径和所有时间轴的数值检查。
- `yarn type-check`、`yarn build:mp-weixin`：Vue/TS 与小程序产物验证。
- 开发快乐区提供胜利/失败预览，不触发结算接口或修改房间积分。
- 设备验收：房主和成员各测一次；正/负/零分；慢网、加载失败、重复消息；播放中切后台/返回；历史查看；小屏/全面屏、iOS/Android 的 Skyline 帧率与翻转效果。
