<script setup lang="ts">
import { ref, computed, watch, onUnmounted } from 'vue'
import { countGraphemes } from 'unicode-segmenter/grapheme'
import { myGameNote } from '@/api/card'
import { localNote, saveLocalNote } from '@/room/lan/gameNote'
import { formatScore, formatDateTime } from '@/utils/format'

const props = defineProps<{
  roomId: string
  settlementId: string
  memberId: string
  lan: boolean
  title: string
  date: string
  score: number
}>()
const note = ref('')
const draft = ref('')
const ready = ref(false)
const failed = ref(false)
const editing = ref(false)
const busy = ref(false)
const emit = defineEmits<{ preview: [value: { note: string; label: string }] }>()
watch([note, ready, failed], () =>
  emit('preview', {
    note: note.value,
    label: failed.value
      ? '重试加载随记'
      : !ready.value
        ? '读取随记中…'
        : note.value
          ? '编辑随记'
          : '写随记',
  }),
)
defineExpose({ open })
const focused = ref(false)
let focusTimer: ReturnType<typeof setTimeout> | undefined
const windowHeight = ref(0)
const topLimit = ref(0)
const bottomInset = ref(0)
const ratio = ref(0.5)
const keyboard = ref(0)
const panelHeight = computed(() =>
  Math.max(
    0,
    Math.min(
      744 * ratio.value + (keyboard.value ? 0 : bottomInset.value),
      windowHeight.value - topLimit.value - keyboard.value,
    ),
  ),
)
// 以面板实际可用空间切换密度，键盘高度、设备宽度和安全区均参与计算。
const usableRpx = computed(
  () => (panelHeight.value - (keyboard.value ? 0 : bottomInset.value)) / ratio.value,
)
const compact = computed(() => usableRpx.value < 620)
const minimal = computed(() => usableRpx.value < 456)
function keyboardChanged({ height }: { height: number }) {
  if (editing.value) keyboard.value = Math.max(0, height)
}
watch(editing, (visible) => {
  clearTimeout(focusTimer)
  if (visible) {
    uni.onKeyboardHeightChange(keyboardChanged)
    focusTimer = setTimeout(() => {
      focused.value = true
    }, 240)
  } else {
    focused.value = false
    keyboard.value = 0
    uni.offKeyboardHeightChange(keyboardChanged)
    uni.hideKeyboard()
  }
})
const error = ref('')
const privacy = computed(() => (props.lan ? '仅保存在本机' : '仅自己可见'))
const clean = computed(() => draft.value.trim())
const count = computed(() => countGraphemes(clean.value))
const dirty = computed(() => clean.value !== note.value)
const canSave = computed(() => dirty.value && !!clean.value && count.value <= 200 && !busy.value)
const scope = computed(() =>
  JSON.stringify([props.lan, props.memberId, props.roomId, props.settlementId]),
)
let version = 0
async function read() {
  const request = ++version
  ready.value = false
  failed.value = false
  try {
    const value = props.lan
      ? localNote(props.memberId, props.roomId, props.settlementId)
      : (await myGameNote(props.settlementId, 'read')).note
    if (request !== version) return
    note.value = value
    ready.value = true
  } catch {
    if (request === version) failed.value = true
  }
}
function changed({ key, text }: { key: string; text: string }) {
  if (key !== scope.value) return
  version++
  note.value = text
  ready.value = true
  failed.value = false
}
uni.$on('private-note-changed', changed)
watch(
  scope,
  () => {
    editing.value = false
    busy.value = false
    note.value = ''
    read()
  },
  { immediate: true },
)
watch(
  () => editing.value && dirty.value,
  (warn) => {
    if (warn) wx.enableAlertBeforeUnload({ message: '放弃这次修改？' })
    else wx.disableAlertBeforeUnload({})
  },
)
onUnmounted(() => {
  clearTimeout(focusTimer)
  uni.offKeyboardHeightChange(keyboardChanged)
  version++
  uni.$off('private-note-changed', changed)
  if (editing.value && dirty.value) wx.disableAlertBeforeUnload({})
})
function open() {
  if (failed.value) {
    read()
    return
  }
  if (!ready.value || editing.value) return
  const info = uni.getSystemInfoSync()
  windowHeight.value = info.windowHeight
  topLimit.value = (info.statusBarHeight || 0) + 44
  bottomInset.value = info.safeArea ? Math.max(0, info.screenHeight - info.safeArea.bottom) : 0
  ratio.value = info.windowWidth / 750
  draft.value = note.value
  keyboard.value = 0
  error.value = ''
  editing.value = true
}
function close() {
  if (busy.value) return
  if (!dirty.value) {
    editing.value = false
    return
  }
  uni.showModal({
    title: '放弃这次修改？',
    content: '未保存的内容将丢失。',
    cancelText: '继续编辑',
    confirmText: '放弃修改',
    success: (r) => {
      if (r.confirm) editing.value = false
    },
  })
}
async function persist() {
  if (!canSave.value) return
  busy.value = true
  error.value = ''
  const key = scope.value
  const value = clean.value
  try {
    if (props.lan) saveLocalNote(props.memberId, props.roomId, props.settlementId, value)
    else await myGameNote(props.settlementId, 'save', value)
    if (scope.value !== key) return
    editing.value = false
    uni.$emit('private-note-changed', { key, text: value })
    uni.showToast({ title: '随记已保存', icon: 'success' })
  } catch {
    error.value = '保存失败，请重试'
  } finally {
    busy.value = false
  }
}
let startY = 0
function start(e: TouchEvent) {
  startY = e.touches[0].clientY
}
function end(e: TouchEvent) {
  if (e.changedTouches[0].clientY - startY > 55) close()
}
</script>
<template>
  <view v-if="editing" class="mask" @tap.stop="close" @touchmove.stop.prevent>
    <view class="backdrop" />
    <view
      :class="['sheet', { compact, minimal }]"
      :style="{
        bottom: keyboard + 'px',
        height: panelHeight + 'px',
        paddingBottom: (keyboard ? 0 : bottomInset) + 'px',
      }"
      @tap.stop
    >
      <view class="heading" @touchstart="start" @touchend="end">
        <view v-if="!minimal" class="handle" />
        <view class="entry">
          <text class="title">本局随记</text>
        </view>
      </view>
      <view v-if="!minimal" class="context">
        <text class="room">{{ title || '本局' }} · {{ formatDateTime(date) }}</text>
        <text :class="['score', score > 0 ? 'win' : score < 0 ? 'loss' : '']">{{
          formatScore(score)
        }}</text>
      </view>
      <view class="field">
        <textarea
          v-model="draft"
          :focus="focused"
          :maxlength="-1"
          :adjust-position="false"
          :disabled="busy"
          :show-confirm-bar="false"
          placeholder="这局有什么想记住的？"
          class="draft"
          @blur="focused = false"
        />
        <view class="meta">
          <view class="privacy"
            ><image src="/static/icons/note-lock.svg" class="icon" />{{ privacy }}</view
          >
          <text :class="['counter', { danger: count > 200 }]">{{
            count > 200 ? '超出 ' + (count - 200) + ' 字' : count + ' / 200'
          }}</text>
        </view>
      </view>
      <view class="footer">
        <view v-if="error" class="danger">{{ error }}</view>
        <button :class="['save', { disabled: !canSave }]" :disabled="!canSave" @tap="persist">
          {{ busy ? '处理中…' : '保存随记' }}
        </button>
      </view>
    </view>
  </view>
</template>
<style scoped lang="scss">
.mask {
  position: fixed;
  top: 0;
  bottom: 0;
  left: 0;
  right: 0;
  z-index: 200000;
}
.backdrop {
  position: absolute;
  top: 0;
  right: 0;
  bottom: 0;
  left: 0;
  background: $color-mask;
  animation: note-mask-in 0.2s ease-out;
}
.sheet {
  @include popup-sheet($color-bg-sheet, 0);
  position: absolute;
  left: 0;
  right: 0;
  display: flex;
  flex-direction: column;
  color: $color-text-1;
  animation: note-rise-in 0.24s cubic-bezier(0.22, 0.8, 0.3, 1);
}
@keyframes note-mask-in {
  from {
    opacity: 0;
  }
  to {
    opacity: 1;
  }
}
@keyframes note-rise-in {
  from {
    transform: translateY(100%);
  }
  to {
    transform: translateY(0);
  }
}
.heading {
  display: flex;
  flex-direction: column;
  flex: none;
}
.handle {
  @include popup-grip;
  margin-bottom: $space-1;
}
.entry,
.context,
.meta,
.privacy {
  display: flex;
  align-items: center;
}
.entry,
.context,
.meta {
  justify-content: space-between;
  flex: none;
}
.entry {
  justify-content: center;
  height: 88rpx;
}
.title {
  @include popup-title;
}
.context {
  height: 52rpx;
  margin-bottom: $space-2;
  color: $color-text-2;
  font-size: $font-caption;
}
.room {
  flex: 1;
  min-width: 0;
  margin-right: 14rpx;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.score {
  font-size: $font-md;
  font-weight: 700;
}
.win {
  color: $color-agree;
}
.loss,
.danger {
  color: $color-danger;
}
.field {
  display: flex;
  flex-direction: column;
  flex: 1;
  min-height: 0;
  background: $color-fill-light;
  border: 2rpx solid #8fb6ff;
  border-radius: $radius-lg;
  padding: $space-3;
}
.draft {
  flex: 1;
  min-height: 0;
  height: 0;
  width: 100%;
  font-size: $font-base;
  line-height: 44rpx;
}
.meta {
  height: 36rpx;
  margin-top: $space-2;
  color: $color-text-2;
  font-size: $font-caption;
}
.icon {
  height: 28rpx;
  width: 28rpx;
  margin-right: $space-1;
}
.footer {
  flex: none;
  padding: $popup-gap 0 $popup-padding-y;
}
.footer .danger {
  font-size: $font-caption;
  padding-bottom: $space-1;
}
.save {
  @include popup-submit;
  padding: 0;
  width: 100%;
}
.save.disabled {
  @include popup-submit-disabled;
}
.compact {
  padding-top: $space-1-half;
}
.compact .entry {
  height: 72rpx;
}
.compact .handle {
  margin-bottom: 0;
}
.compact .context {
  margin-bottom: $space-1;
  height: 44rpx;
}
.compact .field {
  padding: 12rpx 18rpx;
}
.compact .meta {
  margin-top: 6rpx;
}
.compact .footer {
  padding: 16rpx 0;
}
.minimal {
  padding-top: 0;
}
.minimal .footer {
  padding: 10rpx 0;
}
.minimal .save {
  height: 80rpx;
}
</style>
