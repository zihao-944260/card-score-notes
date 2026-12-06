/*
 * UI 真交互验证（miniprogram-automator 驱动微信 DevTools 模拟器）
 * 前提：后端 :3000（MOCK_LOGIN=1）在跑；前端 dev 产物 dist/dev/mp-weixin 已编译。
 * 产物：脚本/ui-shots/*.png + 控制台 RESULTS JSON。
 * 单 mock 用户：记分/结算/转送提醒需进 2 人房当第 3 人触发（见 DEEP 段，改测试数据）。
 */
const automator = require('miniprogram-automator')
const path = require('path')
const fs = require('fs')

const PROJECT = path.resolve(__dirname, '..')
const CLI = 'D:\\WeChatDevelop\\微信web开发者工具\\cli.bat'
const OUT = path.resolve(__dirname, 'ui-shots')
fs.mkdirSync(OUT, { recursive: true })

// 已知测试数据
const ROOM_ME = 'b8d17fde-2e74-49b5-b19e-1efa5484dcb9' // mock_me 自己的房，房号 0946，1 人
const CODE_2P = '7105' // 2 人房（openId_A/B）

const wait = (ms) => new Promise((r) => setTimeout(r, ms))
const log = (m) => console.log('[ui-verify]', m)
const results = []

async function readText(page, sel) {
  try {
    const el = await page.waitFor(sel, { timeout: 15000 })
    return (await el.text()) || ''
  } catch (e) {
    return '(未找到 ' + sel + '：' + e.message + ')'
  }
}
async function count(page, sel) {
  try {
    return (await page.all(sel)).length
  } catch {
    return -1
  }
}

;(async () => {
  log('启动 DevTools + automation …')
  const client = await automator.launch({ projectPath: PROJECT, cliPath: CLI })
  const app = await client.miniprogram
  await app.launch()
  log('app 已启动')

  async function shot(page, name) {
    const f = path.join(OUT, name + '.png')
    await page.screenshot({ path: f })
    log('截图 → ' + f)
  }

  // ① 首页
  await app.reLaunch({ url: '/pages/home/index', timeout: 20000 })
  let page = await app.currentPage()
  await wait(1500)
  const homeCells = await count(page, '.home-room-cell')
  await shot(page, '1-home')
  results.push({ step: '①首页', 我的房间数: homeCells, expect: '1（房号 0946）' })

  // ② 我的 → 登录断言
  await app.reLaunch({ url: '/pages/mine/index', timeout: 20000 })
  page = await app.currentPage()
  let mineName = ''
  for (let i = 0; i < 4; i++) {
    mineName = await readText(page, '.mine-page__profile-name')
    if (mineName === 'mock_me') break
    await wait(1000)
  }
  await shot(page, '2-mine')
  results.push({ step: '②我的·登录断言', openId: mineName, pass: mineName === 'mock_me' })

  // ③ 打开自己的房 0946 → 证 WS「在线」
  await app.reLaunch({ url: '/pages/home/index', timeout: 20000 }).catch(() => {})
  await app.navigateTo({ url: '/pages/room/index?roomId=' + ROOM_ME, timeout: 20000 })
  page = await app.currentPage()
  const roomCode = await readText(page, '.room-page__code')
  await wait(2000) // 等 WS 连上
  const conn = await readText(page, '.room-page__conn')
  const roomMembers = await count(page, '.member-ring__item')
  await shot(page, '3-room-0946')
  results.push({
    step: '③房 0946',
    房号文本: roomCode,
    连接状态: conn,
    成员数: roomMembers,
    expect: '在线',
  })

  // ④ 战绩
  await app.reLaunch({ url: '/pages/stats/index', timeout: 20000 })
  page = await app.currentPage()
  const metrics = await page
    .all('.stats-page__metric-value')
    .then((a) => a.map((e) => e.text()))
    .catch(() => ['(err)'])
  const statCells = await count(page, '.room-cell')
  await wait(500)
  await shot(page, '4-stats')
  results.push({
    step: '④战绩',
    三指标: metrics,
    局列表条数: statCells,
    note: '指标序=总局数/胜率/累计净额',
  })

  // ⑤ 结算视图（自己的房）
  await app
    .navigateTo({ url: '/pages/settle/index?roomId=' + ROOM_ME, timeout: 20000 })
    .catch(() => {})
  page = await app.currentPage()
  await wait(1500)
  const settleBtn = await count(page, '.settle-page__btn')
  await shot(page, '5-settle-view')
  results.push({ step: '⑤结算视图', 有结算按钮数: settleBtn, note: '1=房主可结算 / 0=已展示方案' })

  // ⑥ DEEP：进 2 人房 7105 当第 3 人 → 记分 → 实时入账 → 结算
  try {
    await app.reLaunch({ url: '/pages/home/index', timeout: 20000 })
    page = await app.currentPage()
    const input = await page.waitFor('.home-page__code-input', { timeout: 15000 })
    await input.input(CODE_2P)
    const joinBtn = await page.waitFor('.home-page__entry-btn', { timeout: 15000 }) // 第一个=进房(code)
    await joinBtn.tap()
    await wait(2500)
    page = await app.currentPage()
    const m2 = await count(page, '.member-ring__item')
    results.push({ step: '⑥a 进 7105', 成员数: m2, expect: 3 })
    await shot(page, '6a-room-7105')

    // 点第一个非本人成员 → 记分面板
    const items = await page.all('.member-ring__item')
    let sheetKeys = 0
    for (let i = 0; i < items.length; i++) {
      await items[i].tap()
      await wait(900)
      sheetKeys = await count(page, '.claim-sheet__key')
      if (sheetKeys > 0) break // 面板开了就停
    }
    results.push({ step: '⑥b 记分面板', 键盘可见: sheetKeys > 0 })

    if (sheetKeys > 0) {
      const keys = await page.all('.claim-sheet__key') // 序:1..9,'.',0,del → '1'在0,'0'在10
      await keys[0].tap()
      await wait(150)
      await keys[10].tap()
      await wait(150)
      const amt = await readText(page, '.claim-sheet__amount')
      const submit = await page.waitFor('.claim-sheet__submit-text', { timeout: 10000 })
      await submit.tap()
      await wait(2500)
      const claimItems = await count(page, '.claim-item')
      results.push({ step: '⑥c 记一笔', 金额显示: amt, 流水条数: claimItems, expect: '≥1' })
      await shot(page, '6c-after-claim')

      // 结算（mock_me 不是 7105 房主 → 应显示"等待房主结算"）
      const ownerSettle = await count(page, '.room-page__settle-btn')
      await count(page, '.settle-page__hint-text')
      results.push({
        step: '⑥d 结算归属',
        房内结算按钮: ownerSettle,
        note: 'mock_me 非房主时=0，属正常',
      })
      if (ownerSettle > 0) {
        const sb = await page.waitFor('.room-page__settle-btn', { timeout: 8000 }).catch(() => null)
        if (sb) {
          await sb.tap()
          await wait(2000)
          page = await app.currentPage()
          results.push({
            step: '⑥e 结算页',
            已结算文本: await readText(page, '.settle-page__settled-text'),
            待结算按钮: await count(page, '.settle-page__btn'),
          })
          await shot(page, '6e-settle')
        }
      }
    } else {
      log('DEEP 记分面板未打开（首个成员可能全为本人或加载慢），跳过')
    }
  } catch (e) {
    log('DEEP 段异常（不影响 ①–⑤ 结论）：' + e.message)
    results.push({ step: '⑥ DEEP', error: e.message })
  }

  try {
    await client.close()
  } catch {
    /* The client may already be disconnected. */
  }
  console.log('\n=================== RESULTS ===================')
  console.log(JSON.stringify(results, null, 2))
  process.exit(0)
})().catch((e) => {
  console.error('FATAL', e && e.stack ? e.stack : e)
  process.exit(1)
})
