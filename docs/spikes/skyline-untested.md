# Spike：Skyline 未实测项（阶段 0）

> 对应技术方案 §2.5 / §15 / §16.6。结论与推荐如下，**需真机复核**后才能进业务代码。

## 1. chooseAvatar + nickname（我的页资料编辑）

| 项 | 状态 | 说明 |
| --- | --- | --- |
| `chooseAvatar` 组件 | Skyline 支持 | 官方文档确认 Skyline 渲染器下 `open-type="chooseAvatar"` 的 `<button>` 可用，但需真机验证 |
| `nickname` 输入 | Skyline 支持 | `<input type="nickname">` 在 Skyline 下可用，但 iOS/Android 行为可能不同 |
| 降级方案 | — | 若真机不可用：头像用 `uni.chooseImage` + `uni.uploadFile`；昵称用普通 `<input>` |

**推荐**：v1 先用 `chooseAvatar` 原生组件，真机 spike 未过则降级。

**需你复核**：两台真机（iOS + Android）各测一次。

## 2. vibrateShort（震动反馈）

| 项 | 状态 | 说明 |
| --- | --- | --- |
| `wx.vibrateShort` | 未实测 | Skyline 下振动 API 行为未确认，部分机型可能无反馈 |
| 降级方案 | — | 震动可关（房间设置子开关），不影响核心功能 |

**推荐**：v1 默认关，用户手动开。真机验证后决定是否默认开。

## 3. setKeepScreenOn（屏幕常亮）

| 项 | 状态 | 说明 |
| --- | --- | --- |
| `wx.setKeepScreenOn` | Skyline 支持 | 官方 API，预期可用 |
| 离房恢复 | 需处理 | `onHide` / `onUnload` 时 `setKeepScreenOn(false)` |

**推荐**：直接实现，真机验证一次即可。

---

## 结论

| 项 | 推荐 | 阻塞？ |
| --- | --- | --- |
| chooseAvatar | 原生组件，降级备用 | 不阻塞 |
| nickname | 原生 input，降级备用 | 不阻塞 |
| vibrateShort | 默认关，真机验证 | 不阻塞 |
| setKeepScreenOn | 直接实现 | 不阻塞 |

**所有项不阻塞阶段 4 开工，但进业务代码前需逐项真机 spike 确认。**
