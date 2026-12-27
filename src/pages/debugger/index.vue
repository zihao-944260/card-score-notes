<script setup lang="ts">
import { LIGHT } from '@/styles/theme'
import { computed, ref } from 'vue'
import { onHide, onLoad, onShow } from '@dcloudio/uni-app'
import type { SettlementOutcome } from '@/utils/settlementIntro'
import { useThemeVars } from '@/composables/useThemeVars'
import { useSafeInset } from '@/composables/useSafeInset'
import { injectFakeUser } from '@/api/card'
import { useCardStore } from '@/stores/card'
import {
  getActualVersion,
  getEffectiveVersion,
  isDebugEnvironment,
  setDebugVersion,
  usesLocalApi,
  type MiniProgramVersion,
} from '@/utils/runtimeEnvironment'
import BaseNavbar from '@/components/base/BaseNavbar/index.vue'
import BaseButton from '@/components/base/BaseButton/index.vue'
import {
  clearLanDebugLogs,
  isLanLoggingEnabled,
  readLanDebugLogs,
  setLanLoggingEnabled,
  subscribeLanDebugLogs,
  type LanDebugEntry,
} from '@/room/lan/debug'
import { ensureRoomMode } from '@/utils/roomMode'

const { vars } = useThemeVars()
const { topInset } = useSafeInset()
const rootStyle = computed(() => `${vars.value}; padding-top: calc(${topInset.value} + 44px);`)
const card = useCardStore()
const selectedVersion = ref<MiniProgramVersion>(getEffectiveVersion())
const actualVersion = getActualVersion()
const versionOptions: Array<{ value: MiniProgramVersion; label: string; target: string }> = [
  { value: 'develop', label: '开发', target: '本地接口' },
  { value: 'trial', label: '体验', target: '线上接口' },
  { value: 'release', label: '线上', target: '线上接口' },
]
const versionName = (version: MiniProgramVersion): string =>
  versionOptions.find((option) => option.value === version)?.label ?? version

function onSelectVersion(version: MiniProgramVersion): void {
  if (version === selectedVersion.value) return
  const previousTarget = usesLocalApi()
  if (!setDebugVersion(version)) {
    uni.showToast({ title: '正式版不可切换', icon: 'none' })
    return
  }
  selectedVersion.value = version
  if (previousTarget !== usesLocalApi()) {
    card.setToken('')
  }
  uni.reLaunch({ url: '/pages/home/index' })
}

const roomCode = ref('')
const nickname = ref('')
const submitting = ref(false)
const lastResult = ref('')
const previewOutcome = ref<SettlementOutcome | null>(null)
const lanLoggingEnabled = ref(isLanLoggingEnabled())
const lanLogs = ref<LanDebugEntry[]>(readLanDebugLogs())
let stopLanLogSubscription: (() => void) | undefined

type StorageEntry = {
  key: string
  value: string
}

const storageEntries = ref<StorageEntry[]>([])
const storageSize = ref(0)
const storageLimit = ref(0)
const storageSummary = computed(() =>
  storageLimit.value
    ? `${storageSize.value} KB / ${storageLimit.value} KB`
    : `${storageSize.value} KB`,
)

function formatStorageValue(value: unknown): string {
  if (typeof value === 'string') return value
  if (value === undefined) return 'undefined'
  try {
    const formatted = JSON.stringify(value, null, 2)
    return formatted === undefined ? String(value) : formatted
  } catch {
    return String(value)
  }
}

function refreshStorage(): void {
  const info = uni.getStorageInfoSync()
  storageSize.value = info.currentSize ?? 0
  storageLimit.value = info.limitSize ?? 0
  storageEntries.value = info.keys
    .slice()
    .sort((left, right) => left.localeCompare(right))
    .map((key) => ({ key, value: formatStorageValue(uni.getStorageSync(key)) }))
}

function clearStorage(): void {
  uni.showModal({
    title: '清除所有 storage？',
    content: '这会删除本地登录、房间和调试数据，且无法恢复。',
    confirmText: '确认清除',
    confirmColor: '#e5484d',
    success: (result) => {
      if (!result.confirm) return
      uni.clearStorageSync()
      refreshStorage()
      uni.showToast({ title: 'storage 已清除', icon: 'success' })
    },
  })
}

function refreshLanLogs(): void {
  lanLoggingEnabled.value = isLanLoggingEnabled()
  lanLogs.value = readLanDebugLogs().slice().reverse()
}

function onLanLoggingChange(event: Event): void {
  const value = (event as unknown as { detail?: { value?: boolean } }).detail?.value === true
  setLanLoggingEnabled(value)
  refreshLanLogs()
}

function clearLanLogs(): void {
  clearLanDebugLogs()
  refreshLanLogs()
}

function copyLanLogs(): void {
  if (!lanLogs.value.length) {
    uni.showToast({ title: '暂无可复制的日志', icon: 'none' })
    return
  }
  const content = lanLogs.value
    .map((entry) => {
      const detail = entry.detail ? `\n  详情: ${entry.detail}` : ''
      return `[${entry.at}] [${entry.level.toUpperCase()}] ${entry.event} (id: ${entry.id})${detail}`
    })
    .join('\n')
  uni.setClipboardData({
    data: content,
    success: () => uni.showToast({ title: '日志已复制', icon: 'success' }),
  })
}

function formatLanLogTime(value: string): string {
  return value.replace('T', ' ').replace('Z', '').slice(5, 19)
}

function lanLogClass(level: LanDebugEntry['level']): string {
  return `lan-log--${level}`
}

function closePreview(): void {
  previewOutcome.value = null
}
const debugBlocked = ref(false)

onLoad(() => {
  debugBlocked.value = !isDebugEnvironment()
})

onShow(() => {
  if (debugBlocked.value) {
    uni.reLaunch({ url: '/pages/home/index' })
    return
  }
  refreshLanLogs()
  refreshStorage()
  stopLanLogSubscription?.()
  stopLanLogSubscription = subscribeLanDebugLogs(refreshLanLogs)
})

onHide(() => {
  closePreview()
  stopLanLogSubscription?.()
  stopLanLogSubscription = undefined
})

async function onInject(): Promise<void> {
  if ((await ensureRoomMode()) === 'lan') {
    uni.showToast({ title: '当前为局域网模式，不能调用服务端调试接口', icon: 'none' })
    return
  }
  const code = roomCode.value.trim()
  const name = nickname.value.trim()
  if (!/^\d{4}$/.test(code)) {
    uni.showToast({ title: '请输入 4 位房间号', icon: 'none' })
    return
  }
  if (!name) {
    uni.showToast({ title: '请填写昵称', icon: 'none' })
    return
  }
  if (submitting.value) return
  submitting.value = true
  try {
    const result = await injectFakeUser(code, { nickname: name })
    lastResult.value = `已注入「${result.nickName}」 · 座位 ${result.seatNo}`
    nickname.value = ''
  } catch {
    // request layer 已展示错误提示
  } finally {
    submitting.value = false
  }
}
</script>

<template>
  <view v-if="!debugBlocked" class="debugger-page" :style="rootStyle">
    <BaseNavbar title="开发快乐区" show-back />
    <scroll-view class="debugger-scroll" scroll-y :show-scrollbar="false">
      <view class="debugger-content">
        <view class="intro">
          <text class="eyebrow">DEVELOPER TOOLS</text>
          <text class="title">房间调试工具</text>
          <text class="desc"
            >向指定房间注入一个不会真实登录的假用户，用来测试多人房间、记账和结算流程。</text
          >
        </view>

        <view v-if="usesLocalApi()" class="tool-card">
          <view class="tool-card__header">
            <text class="tool-card__title">注入假用户</text>
            <text class="tool-card__tag">仅本地接口</text>
          </view>
          <text class="hint">系统会自动生成 UUID 作为用户标识，并从 8 个头像中随机分配一个。</text>

          <view class="field">
            <text class="label">房间号</text>
            <input
              v-model="roomCode"
              class="input"
              type="number"
              maxlength="4"
              placeholder="请输入 4 位房间号"
            />
          </view>
          <view class="field">
            <text class="label">昵称</text>
            <input v-model="nickname" class="input" maxlength="30" placeholder="例如 测试玩家 1" />
          </view>

          <BaseButton :disabled="submitting" @tap="onInject">{{
            submitting ? '注入中…' : '注入假用户'
          }}</BaseButton>
          <text v-if="lastResult" class="result">{{ lastResult }}</text>
        </view>
        <view v-else class="tool-card">
          <view class="tool-card__header">
            <text class="tool-card__title">注入假用户</text>
            <text class="tool-card__tag">仅本地接口</text>
          </view>
          <text class="desc">切换到开发接口后可使用此工具。</text>
        </view>

        <view class="intro section-intro">
          <text class="title">接口版本切换</text>
          <text class="desc"
            >开发连接本地接口，体验和线上连接线上接口。仅切换本次运行的接口目标，不改变已安装的小程序版本。</text
          >
        </view>

        <view class="tool-card">
          <view class="tool-card__header">
            <text class="tool-card__title">选择调试版本</text>
            <text class="tool-card__tag">当前微信{{ versionName(actualVersion) }}版</text>
          </view>
          <text class="hint">选择后返回首页；下次启动恢复为微信实际版本。</text>
          <view class="version-options">
            <view
              v-for="option in versionOptions"
              :key="option.value"
              class="version-option"
              :class="{ 'version-option--selected': selectedVersion === option.value }"
              @tap="onSelectVersion(option.value)"
            >
              <text class="version-option__label">{{ option.label }}</text>
              <text class="version-option__target">{{ option.target }}</text>
            </view>
          </view>
        </view>

        <view class="intro section-intro">
          <text class="title">局域网调试日志</text>
          <text class="desc"
            >只在开发版或体验版记录 UDP 创建、绑定、握手、收发和异常信息，不记录房间密钥。</text
          >
        </view>

        <view class="tool-card lan-log-card">
          <view class="tool-card__header">
            <view>
              <text class="tool-card__title">记录局域网日志</text>
              <text class="lan-log-status">{{ lanLoggingEnabled ? '已开启' : '已关闭' }}</text>
            </view>
            <switch
              :checked="lanLoggingEnabled"
              :color="LIGHT.primary"
              @change="onLanLoggingChange"
            />
          </view>
          <view class="lan-log-actions">
            <text class="hint">最多保留最近 200 条，关闭后不再写入。</text>
            <view class="lan-log-action-group">
              <text class="lan-log-copy" @tap="copyLanLogs">复制全部</text>
              <text class="lan-log-clear" @tap="clearLanLogs">清空</text>
            </view>
          </view>
          <scroll-view v-if="lanLogs.length" class="lan-log-list" scroll-y>
            <view v-for="entry in lanLogs" :key="entry.id" class="lan-log-entry">
              <text class="lan-log-time">{{ formatLanLogTime(entry.at) }}</text>
              <text :class="['lan-log-level', lanLogClass(entry.level)]">{{
                entry.level.toUpperCase()
              }}</text>
              <text class="lan-log-event">{{ entry.event }}</text>
              <text v-if="entry.detail" class="lan-log-detail">{{ entry.detail }}</text>
            </view>
          </scroll-view>
          <text v-else class="lan-log-empty">暂无日志。开启后重新创建或加入局域网房间。</text>
        </view>

        <view class="intro section-intro">
          <text class="title">本地 storage</text>
          <text class="desc"
            >查看当前小程序保存的本地数据。清除后需要重新登录，房间和调试数据也会被删除。</text
          >
        </view>

        <view class="tool-card storage-card">
          <view class="tool-card__header">
            <view>
              <text class="tool-card__title">storage 数据</text>
              <text class="storage-status"
                >{{ storageEntries.length }} 项 · {{ storageSummary }}</text
              >
            </view>
            <text class="storage-refresh" @tap="refreshStorage">刷新</text>
          </view>
          <view class="storage-actions">
            <text class="hint">所有 key 和对应值均来自当前设备。</text>
            <text class="storage-clear" @tap="clearStorage">清除全部</text>
          </view>
          <scroll-view v-if="storageEntries.length" class="storage-list" scroll-y>
            <view v-for="entry in storageEntries" :key="entry.key" class="storage-entry">
              <text class="storage-key">{{ entry.key }}</text>
              <text class="storage-value">{{ entry.value }}</text>
            </view>
          </scroll-view>
          <text v-else class="lan-log-empty">当前 storage 为空。</text>
        </view>

        <view class="intro section-intro">
          <text class="title">动画结算预览</text>
          <text class="desc">预览结算成功或失败时的动画效果，不会创建结算或修改房间积分。</text>
        </view>

        <view class="tool-card">
          <view class="tool-card__header">
            <text class="tool-card__title">播放动画</text>
            <text class="tool-card__tag">仅调试</text>
          </view>
          <text class="hint">选择一种结算结果，查看对应的动画表现。</text>
          <BaseButton @tap="previewOutcome = 'win'">播放胜利动画（+128）</BaseButton>
          <view style="height: 20rpx" />
          <BaseButton @tap="previewOutcome = 'lose'">播放失败动画（−64）</BaseButton>
        </view>
      </view>
    </scroll-view>
    <settlement-animation
      v-if="previewOutcome"
      :outcome="previewOutcome"
      :score="previewOutcome === 'win' ? '+128' : '-64'"
      @finish="closePreview"
    />
  </view>
</template>

<style lang="scss" scoped>
.debugger-page {
  height: 100vh;
  min-height: 100vh;
  background: $page-grad;
  display: flex;
  flex-direction: column;
  box-sizing: border-box;
  overflow: hidden;
}
.debugger-scroll {
  flex: 1;
  height: 0;
  min-height: 0;
}
.debugger-content {
  padding: $space-5 $page-gutter 80rpx;
}
.version-options {
  display: flex;
  gap: $space-1-half;
}
.version-option {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 6rpx;
  padding: 18rpx $space-1;
  border: 2rpx solid $color-border;
  border-radius: $radius-md;
  background: $color-fill-light;
}
.version-option--selected {
  border-color: $color-primary;
  background: $color-primary-light;
}
.version-option__label {
  color: $color-text-1;
  font-size: $font-body;
  font-weight: $font-weight-bold;
}
.version-option__target {
  color: $color-text-3;
  font-size: $font-xs;
}
.intro {
  display: flex;
  flex-direction: column;
  gap: $space-1-half;
  margin-bottom: $space-4;
}
.section-intro {
  margin-top: $space-6;
}
.eyebrow {
  color: $color-primary;
  font-size: $font-tiny;
  font-weight: $font-weight-bold;
  letter-spacing: 2rpx;
}
.title {
  color: $color-text-1;
  font-size: 44rpx;
  font-weight: $font-weight-bold;
}
.desc,
.hint {
  color: $color-text-3;
  font-size: $font-sm;
  line-height: 1.6;
}
.tool-card {
  @include card;
  padding: $card-padding;
}
.tool-card + .tool-card {
  margin-top: $card-gap;
}
.tool-card__header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-bottom: $space-1-half;
}
.tool-card__title {
  @include card-title;
}
.tool-card__tag {
  padding: $space-1 14rpx;
  border-radius: $radius-round;
  background: $color-primary-light;
  color: $color-primary;
  font-size: $font-tiny;
}
.lan-log-status {
  display: block;
  margin-top: $space-1;
  color: $color-text-3;
  font-size: $font-xs;
}
.lan-log-actions {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: $space-2;
}
.lan-log-actions .hint {
  margin-bottom: 0;
}
.lan-log-clear {
  flex-shrink: 0;
  color: $color-primary;
  font-size: $font-caption;
}
.lan-log-action-group {
  display: flex;
  flex-shrink: 0;
  align-items: center;
  gap: $space-3;
}
.lan-log-copy {
  color: $color-primary;
  font-size: $font-caption;
}
.lan-log-list {
  height: 420rpx;
  margin-top: $space-2-half;
  padding: $space-2;
  border-radius: $radius-md;
  background: #111827;
  box-sizing: border-box;
}
.lan-log-entry {
  display: grid;
  grid-template-columns: 116rpx 76rpx 1fr;
  gap: $space-1;
  padding: $space-1 0;
  border-bottom: 1rpx solid rgba(255, 255, 255, 0.08);
  color: #e5e7eb;
  font-size: $font-tiny;
  line-height: 1.45;
}
.lan-log-time,
.lan-log-detail {
  color: #9ca3af;
}
.lan-log-level {
  font-weight: $font-weight-bold;
}
.lan-log--debug {
  color: #93c5fd;
}
.lan-log--info {
  color: #86efac;
}
.lan-log--warn {
  color: #fde68a;
}
.lan-log--error {
  color: #fca5a5;
}
.lan-log-event {
  min-width: 0;
  word-break: break-all;
}
.lan-log-detail {
  grid-column: 1 / -1;
  word-break: break-all;
}
.lan-log-empty {
  display: block;
  margin-top: $space-2-half;
  color: $color-text-3;
  font-size: $font-caption;
}
.storage-status {
  display: block;
  margin-top: $space-1;
  color: $color-text-3;
  font-size: $font-xs;
}
.storage-refresh,
.storage-clear {
  flex-shrink: 0;
  color: $color-primary;
  font-size: $font-caption;
}
.storage-clear {
  color: $color-danger;
}
.storage-actions {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: $space-2;
}
.storage-actions .hint {
  margin-bottom: 0;
}
.storage-list {
  height: 560rpx;
  margin-top: $space-2-half;
  padding: $space-2;
  border-radius: $radius-md;
  background: #111827;
  box-sizing: border-box;
}
.storage-entry {
  padding: 14rpx 0;
  border-bottom: 1rpx solid rgba(255, 255, 255, 0.08);
}
.storage-key {
  display: block;
  color: #93c5fd;
  font-size: $font-caption;
  font-weight: $font-weight-bold;
  word-break: break-all;
}
.storage-value {
  display: block;
  margin-top: $space-1;
  color: #e5e7eb;
  font-family: monospace;
  font-size: $font-xs;
  line-height: 1.45;
  white-space: pre-wrap;
  word-break: break-all;
}
.hint {
  display: block;
  margin-bottom: $space-3-half;
}
.field {
  margin-bottom: $space-3;
}
.label {
  display: block;
  margin-bottom: $space-1-half;
  color: $color-text-2;
  font-size: $font-sm;
  font-weight: $font-weight-semibold;
}
.input {
  width: 100%;
  height: 84rpx;
  padding: 0 $space-3;
  box-sizing: border-box;
  border-radius: $radius-md;
  background: $color-fill-light;
  color: $color-text-1;
  font-size: $font-body;
}
.result {
  display: block;
  margin-top: $space-3;
  padding: $space-2-half;
  border-radius: $radius-md;
  background: $color-agree-light;
  color: $color-agree;
  font-size: $font-caption;
  line-height: 1.5;
}
</style>
