<script setup lang="ts">
/**
 * RoomSettingsSheet —— 房间设置浮层（§8.4，本设备本地偏好）
 * 转送提醒（语音+震动子项）
 */
import { computed, getCurrentInstance, nextTick, onBeforeUnmount, ref, watch } from 'vue'
import { useCardStore } from '@/stores/card'
import { getVoiceCards, setRoomVoice, setRoomConversionRate, updatePotSettings } from '@/api/card'
import { useSafeInset } from '@/composables/useSafeInset'
import BaseButton from '@/components/base/BaseButton/index.vue'
import { isLanOnlyMode } from '@/utils/roomMode'
import { sendLanCommand } from '@/room/lan/client'

const props = withDefaults(
  defineProps<{
    visible: boolean
    roomId?: string
    canEditConversionRate?: boolean
    conversionRate?: number
    conversionRateLocked?: boolean
    potEnabled?: boolean
    potStakeCent?: number
    canEditPotSettings?: boolean
    potLocked?: boolean
    mode?: 'server' | 'lan'
  }>(),
  {
    roomId: undefined,
    canEditConversionRate: false,
    conversionRate: 1,
    conversionRateLocked: false,
    potEnabled: false,
    potStakeCent: 1,
    canEditPotSettings: false,
    potLocked: false,
    mode: 'server',
  },
)
const emit = defineEmits<{ close: []; 'pot-change': [enabled: boolean, stakeCent: number] }>()

const card = useCardStore()
const { statusBar } = useSafeInset()
const instance = getCurrentInstance()
const sheetFull = ref(false)
const safeAreaStyle = computed(() => ({ height: `${statusBar.value}px` }))
const windowHeight = uni.getSystemInfoSync().windowHeight || 0
let sheetMeasureTimer: ReturnType<typeof setInterval> | null = null
const roomRate = computed(() => props.conversionRate ?? card.currentRoom?.conversionRate ?? 1)
const roomRateLocked = computed(
  () => props.conversionRateLocked || card.currentRoom?.conversionRateLocked === true,
)
const rateInput = ref(String(roomRate.value))
const potEnabled = ref(props.potEnabled)
const potStake = ref(String(props.potStakeCent))
const potSaving = ref(false)
const potControlsDisabled = computed(
  () => potEnabled.value || props.potLocked || !props.canEditPotSettings || potSaving.value,
)

watch(roomRate, (value) => {
  rateInput.value = String(value)
})
watch(
  () => props.potEnabled,
  (value) => {
    potEnabled.value = value
  },
)
watch(
  () => props.potStakeCent,
  (value) => {
    potStake.value = String(value)
  },
)
function switchVal(e: unknown): boolean {
  return !!(e as { detail?: { value?: boolean } }).detail?.value
}

function onToggle(key: 'transferReminder' | 'transferVibrate', value: boolean): void {
  card.updateSettings({ [key]: value })
}

const lanVoiceDisabled = computed(() => props.mode === 'lan' || isLanOnlyMode())
const lanVoiceHint = '局域网模式暂不支持语音播报'
const canEditRoomVoice = computed(
  () =>
    !!props.roomId &&
    card.currentRoom?.roomId === props.roomId &&
    card.currentRoom.status === 'active' &&
    card.currentRoom.ownerOpenId === card.authOpenId,
)
const roomVoice = computed(
  () =>
    !!props.roomId &&
    card.currentRoom?.roomId === props.roomId &&
    !lanVoiceDisabled.value &&
    card.currentRoom.roomVoice === true,
)
const savingVoice = ref(false)
const voiceAvailable = computed(
  () =>
    !!props.roomId &&
    !lanVoiceDisabled.value &&
    card.currentRoom?.roomId === props.roomId &&
    card.currentRoom.status === 'active',
)
const personalVoice = computed(
  () => card.currentRoom?.members?.find((m) => m.openId === card.authOpenId)?.personalVoice,
)
// 原生 switch 在 change 前已切换外观。语音开关只显示服务端确认的房间状态。
const personalChecked = computed(
  () => voiceAvailable.value && !roomVoice.value && personalVoice.value === true,
)
const unlocked = computed(() => personalVoice.value != null)
function confirmCard(remaining: number, all: boolean): Promise<boolean> {
  return new Promise((resolve) =>
    uni.showModal({
      title: '使用 1 张播报卡？',
      content: `开启${all ? '全房流水' : '个人收款'}播报，剩余 ${remaining} 张，使用后还剩 ${remaining - 1} 张。本房间重复开启或切换播报模式不再扣卡。`,
      confirmText: '确认使用',
      cancelText: '取消',
      success: (r) => resolve(r.confirm),
      fail: () => resolve(false),
    }),
  )
}
async function changeVoice(enabled: boolean, scope: 'room' | 'personal') {
  const id = props.roomId
  if (!id || savingVoice.value || !voiceAvailable.value) return
  if (scope === 'room' ? !canEditRoomVoice.value : roomVoice.value) return
  const active = card.captureRoomSession(id)
  const account = card.authOpenId
  savingVoice.value = true
  try {
    const consume = enabled && !unlocked.value
    if (consume) {
      const { remaining } = await getVoiceCards()
      if (!active() || !props.visible || account !== card.authOpenId) return
      if (!remaining) {
        uni.showModal({
          title: '播报卡已用完',
          content: '已解锁的房间仍可继续使用语音播报。',
          showCancel: false,
        })
        return
      }
      if (!(await confirmCard(remaining, scope === 'room'))) return
    }
    if (!active() || account !== card.authOpenId || !props.visible) return
    const apply = card.beginRoomRead(id)
    apply(await setRoomVoice(id, enabled, scope, consume))
    if (consume) uni.showToast({ title: '本房间已解锁播报', icon: 'none' })
  } catch (error) {
    uni.showToast({
      title: error instanceof Error ? error.message : '设置失败，请重试',
      icon: 'none',
    })
  } finally {
    savingVoice.value = false
  }
}

function onRateInput(e: unknown): void {
  if (roomRateLocked.value) return
  const value = String((e as { detail?: { value?: string } }).detail?.value ?? '')
  rateInput.value = value.replace(/\D/g, '')
}

async function confirmRate(): Promise<void> {
  const rate = Number(rateInput.value)
  if (!Number.isInteger(rate) || rate <= 0) {
    uni.showToast({ title: '请输入大于 0 的整数', icon: 'none' })
    return
  }
  if (!props.roomId) return
  try {
    if (props.mode === 'lan' || isLanOnlyMode())
      await sendLanCommand(props.roomId, { kind: 'conversion-rate', conversionRate: rate })
    else {
      const id = props.roomId
      const result = await setRoomConversionRate(id, rate)
      card.confirmRoomRate(id, result.conversionRate, result.stateVersion)
    }
  } catch {
    // request layer or LAN command displays the error
  }
}

function selectPotStake(value: number): void {
  if (potControlsDisabled.value) return
  potStake.value = String(value)
  void savePotSettings(potEnabled.value, String(value))
}

function onPotToggle(event: unknown): void {
  if (potControlsDisabled.value) return
  const enabled = switchVal(event)
  void savePotSettings(enabled, potStake.value)
}

async function savePotSettings(
  enabled = potEnabled.value,
  stakeValue = potStake.value,
): Promise<void> {
  if (!props.roomId || potControlsDisabled.value) return
  const stake = Number(stakeValue)
  if (!Number.isInteger(stake) || stake < 1 || stake > 10000) {
    uni.showToast({ title: '请输入 1 到 10000 的整数积分', icon: 'none' })
    potEnabled.value = props.potEnabled
    potStake.value = String(props.potStakeCent)
    return
  }
  potEnabled.value = enabled
  potSaving.value = true
  try {
    if (props.mode === 'lan' || isLanOnlyMode())
      await sendLanCommand(props.roomId, { kind: 'pot-settings', enabled, stakeCent: stake })
    else await updatePotSettings(props.roomId, enabled, stake)
    emit('pot-change', enabled, stake)
    uni.showToast({ title: '底池设置已保存', icon: 'none' })
  } catch {
    potEnabled.value = props.potEnabled
    potStake.value = String(props.potStakeCent)
  } finally {
    potSaving.value = false
  }
}

function closeSettings(): void {
  emit('close')
}

function measureSheetSize(): void {
  const query = uni.createSelectorQuery()
  if (instance?.proxy) query.in(instance.proxy)
  query
    .select('.room-settings-overlay__scroll')
    .boundingClientRect((result) => {
      const rect = result as { height?: number; top?: number } | null
      if (!rect) return
      if (typeof rect.height === 'number' && rect.height > 0 && windowHeight > 0) {
        sheetFull.value = rect.height >= windowHeight - 2
      } else if (typeof rect.top === 'number') {
        sheetFull.value = rect.top <= 1
      }
    })
    .exec()
}

watch(
  () => props.visible,
  async (visible) => {
    if (sheetMeasureTimer) clearInterval(sheetMeasureTimer)
    sheetMeasureTimer = null
    if (!visible) {
      sheetFull.value = false
      return
    }
    await nextTick()
    measureSheetSize()
    sheetMeasureTimer = setInterval(measureSheetSize, 250)
  },
)

onBeforeUnmount(() => {
  if (sheetMeasureTimer) clearInterval(sheetMeasureTimer)
})
</script>

<template>
  <view v-if="props.visible" class="room-settings-overlay">
    <view class="room-settings-overlay__mask" @tap="closeSettings" />
    <scroll-view
      class="room-settings-overlay__viewport"
      :scroll-y="false"
      :show-scrollbar="false"
      :bounces="false"
      @tap="closeSettings"
    >
      <draggable-sheet
        id="room-settings-draggable-sheet"
        class="room-settings-overlay__native"
        style="position: fixed; top: 0; right: 0; bottom: 0; left: 0; z-index: 1000"
        :initial-child-size="0.65"
        :min-child-size="0.35"
        :max-child-size="1"
        :snap="true"
        :snap-sizes="[0.65]"
      >
        <scroll-view
          class="room-settings-overlay__scroll"
          :scroll-y="true"
          :show-scrollbar="false"
          type="list"
          associative-container="draggable-sheet"
          @tap.stop
        >
          <view class="room-settings">
            <view class="room-settings__safe" :style="safeAreaStyle">
              <view
                class="room-settings__grabber"
                :class="{ 'room-settings__grabber--hidden': sheetFull }"
              >
                <view class="room-settings__grabber-pill" />
                <text>拖动调整高度</text>
              </view>
            </view>
            <view class="room-settings__head">
              <text class="room-settings__title">房间设置</text>
            </view>

            <view v-if="props.roomId" class="room-settings__group">
              <view class="room-settings__conversion-head">
                <view>
                  <text class="room-settings__label">换算比例</text>
                  <text class="room-settings__hint">结算方案积分 × 此数值</text>
                </view>
                <text v-if="!props.canEditConversionRate" class="room-settings__locked"
                  >仅房主可修改</text
                >
                <text v-else-if="roomRateLocked" class="room-settings__locked">已确认</text>
              </view>
              <view class="room-settings__conversion-line">
                <input
                  class="room-settings__rate-input"
                  :class="{
                    'room-settings__rate-input--locked':
                      roomRateLocked || !props.canEditConversionRate,
                  }"
                  :value="rateInput"
                  type="number"
                  maxlength="6"
                  placeholder="请输入整数"
                  :disabled="roomRateLocked || !props.canEditConversionRate"
                  @input="onRateInput"
                />
                <text class="room-settings__rate-unit">倍</text>
                <BaseButton
                  v-if="props.canEditConversionRate && !roomRateLocked"
                  class="room-settings__rate-confirm"
                  @tap="confirmRate"
                  >确认比例</BaseButton
                >
              </view>
            </view>

            <view v-if="props.roomId" class="room-settings__group">
              <view class="room-settings__pot-head">
                <view>
                  <text class="room-settings__label">开启底池</text>
                  <text class="room-settings__hint"
                    >开启即扣除所有在场玩家底注；新玩家加入自动投入</text
                  >
                </view>
                <switch
                  :checked="potEnabled"
                  :disabled="potControlsDisabled"
                  :color="potControlsDisabled ? '#a6abb2' : '#2b6de8'"
                  @change="onPotToggle"
                />
              </view>
              <view
                class="room-settings__pot-options"
                :class="{ 'room-settings__pot-options--disabled': potControlsDisabled }"
              >
                <text class="room-settings__hint">每人每把投入</text>
                <text v-if="potEnabled || props.potLocked" class="room-settings__locked"
                  >底池已开启，设置已锁定</text
                >
                <view class="room-settings__pot-presets">
                  <view
                    v-for="amount in [1, 5, 10, 20, 50]"
                    :key="amount"
                    :class="[
                      'room-settings__pot-chip',
                      { 'room-settings__pot-chip--active': Number(potStake) === amount },
                    ]"
                    @tap="selectPotStake(amount)"
                    >{{ amount }} 分</view
                  >
                </view>
                <view class="room-settings__pot-custom">
                  <input
                    v-model="potStake"
                    type="number"
                    maxlength="5"
                    :disabled="potControlsDisabled"
                    @blur="savePotSettings()"
                  />
                  <text>分 / 人 / 把</text>
                </view>
                <text v-if="!props.canEditPotSettings" class="room-settings__locked"
                  >仅房主可修改</text
                >
              </view>
            </view>

            <view class="room-settings__group">
              <view class="room-settings__row">
                <text class="room-settings__label">转送提醒（有人给我转积分）</text>
                <switch
                  :checked="card.settings.transferReminder"
                  color="#2b6de8"
                  @change="onToggle('transferReminder', switchVal($event))"
                />
              </view>
              <text v-if="!props.roomId && !lanVoiceDisabled" class="room-settings__hint"
                >语音播报需在联网房间内使用播报卡开启。</text
              >
              <view
                v-if="
                  card.settings.transferReminder ||
                  lanVoiceDisabled ||
                  canEditRoomVoice ||
                  roomVoice
                "
                class="room-settings__subs"
              >
                <view
                  v-if="canEditRoomVoice || (voiceAvailable && roomVoice)"
                  class="room-settings__row room-settings__row--sub"
                >
                  <view class="room-settings__voice-copy">
                    <text class="room-settings__label">{{
                      canEditRoomVoice ? '全房流水播报' : '房主已开启全房流水播报'
                    }}</text>
                    <text class="room-settings__hint">{{
                      lanVoiceDisabled ? lanVoiceHint : '仅房主设备播报，暂停全员个人语音'
                    }}</text>
                    <text v-if="canEditRoomVoice && voiceAvailable" class="room-settings__hint">{{
                      unlocked ? '本房间已解锁' : '与个人播报共用 1 张播报卡'
                    }}</text>
                  </view>
                  <view v-if="canEditRoomVoice" class="voice-control">
                    <switch
                      :checked="roomVoice"
                      :disabled="!voiceAvailable"
                      color="#2b6de8"
                      aria-hidden="true"
                    />
                    <!-- 由透明点击层发起确认，原生开关仅展示已保存的状态。 -->
                    <view
                      class="voice-control__tap"
                      aria-role="switch"
                      :aria-label="'全房流水播报，' + (roomVoice ? '已开启' : '已关闭')"
                      :aria-disabled="!voiceAvailable || savingVoice"
                      @tap.stop="changeVoice(!roomVoice, 'room')"
                    />
                  </view>
                </view>
                <view
                  v-if="
                    (card.settings.transferReminder && voiceAvailable) ||
                    lanVoiceDisabled ||
                    roomVoice
                  "
                  :class="{ 'room-settings__row--disabled': roomVoice }"
                  class="room-settings__row room-settings__row--sub"
                >
                  <view
                    ><text class="room-settings__label">个人语音播报</text>
                    <text class="room-settings__hint">{{
                      lanVoiceDisabled
                        ? lanVoiceHint
                        : roomVoice
                          ? '全房播报中，个人语音已暂停'
                          : unlocked
                            ? '本房间已解锁'
                            : '首次开启消耗 1 张播报卡'
                    }}</text></view
                  >
                  <view class="voice-control">
                    <switch
                      :checked="personalChecked"
                      :disabled="!voiceAvailable || roomVoice"
                      color="#2b6de8"
                      aria-hidden="true"
                    />
                    <!-- 由透明点击层发起确认，原生开关仅展示已保存的状态。 -->
                    <view
                      class="voice-control__tap"
                      aria-role="switch"
                      :aria-label="'个人语音播报，' + (personalChecked ? '已开启' : '已关闭')"
                      :aria-disabled="!voiceAvailable || roomVoice || savingVoice"
                      @tap.stop="changeVoice(!personalChecked, 'personal')"
                    />
                  </view>
                </view>
                <view
                  v-if="card.settings.transferReminder"
                  class="room-settings__row room-settings__row--sub"
                >
                  <text class="room-settings__label">震动</text>
                  <switch
                    :checked="card.settings.transferVibrate"
                    color="#2b6de8"
                    @change="onToggle('transferVibrate', switchVal($event))"
                  />
                </view>
              </view>
            </view>
          </view>
        </scroll-view>
      </draggable-sheet>
    </scroll-view>
  </view>
</template>

<style lang="scss" scoped>
.room-settings {
  display: flex;
  flex-direction: column;
  gap: 0;
  width: 100%;
  min-height: 100%;
  padding-bottom: calc(env(safe-area-inset-bottom) + $space-2);
  box-sizing: border-box;
}
.room-settings-overlay {
  position: fixed;
  top: 0;
  right: 0;
  bottom: 0;
  left: 0;
  z-index: 999;
  overflow: hidden;
}
.room-settings-overlay__mask {
  position: absolute;
  top: 0;
  right: 0;
  bottom: 0;
  left: 0;
  z-index: 0;
  background: rgba(20, 25, 36, 0.48);
  animation: room-settings-mask-in 0.2s ease-out;
}
.room-settings-overlay__viewport {
  position: absolute;
  top: 0;
  right: 0;
  bottom: 0;
  left: 0;
  z-index: 1;
  width: 100%;
  height: 100%;
}
.room-settings-overlay__native {
  display: block;
  width: 100%;
  height: 100%;
}
.room-settings-overlay__scroll {
  width: 100%;
  height: 100%;
  box-sizing: border-box;
  padding: $space-4;
  padding-top: $space-4;
  background-color: $color-bg-page;
  border-radius: $radius-lg $radius-lg 0 0;
  box-shadow: $shadow-popup;
  animation: room-settings-rise-in 0.24s cubic-bezier(0.22, 0.8, 0.3, 1);
}

@keyframes room-settings-mask-in {
  from {
    opacity: 0;
  }
  to {
    opacity: 1;
  }
}

@keyframes room-settings-rise-in {
  from {
    transform: translateY(100%);
  }
  to {
    transform: translateY(0);
  }
}
.room-settings__safe {
  display: flex;
  flex-shrink: 0;
  align-items: center;
  justify-content: center;
  width: 100%;
  padding-top: 18rpx;
  margin-bottom: 0;
}
.room-settings__grabber {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 6rpx;
  color: $color-text-3;
  font-size: $font-xs;
  transition: opacity 120ms ease;
}
.room-settings__grabber--hidden {
  opacity: 0;
}
.room-settings__grabber-pill {
  width: 80rpx;
  height: 8rpx;
  border-radius: 999rpx;
  background: $color-text-3;
}
.room-settings__pot-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: $space-2 0;
}
.room-settings__pot-options {
  padding: 8rpx 0 16rpx;
}
.room-settings__pot-presets {
  display: flex;
  flex-wrap: wrap;
  gap: 16rpx;
  margin: 16rpx 0;
}
.room-settings__pot-chip {
  @include score-number;
  min-width: 112rpx;
  padding: 14rpx 22rpx;
  border-radius: 999rpx;
  background: #f2f3f5;
  color: $color-text-2;
  text-align: center;
  font-size: $font-sm;
}
.room-settings__pot-chip--active {
  background: #eaf1fe;
  color: $color-primary;
  box-shadow: inset 0 0 0 2rpx $color-primary;
}
.room-settings__pot-custom {
  display: flex;
  align-items: center;
  gap: 16rpx;
}
.room-settings__pot-custom input {
  @include score-number;
  flex: 1;
  height: 76rpx;
  padding: 0 20rpx;
  border: 2rpx solid $color-border;
  border-radius: $radius-md;
  background: #fff;
}
.room-settings__pot-options--disabled {
  .room-settings__pot-chip,
  .room-settings__pot-custom input {
    background: #f2f3f5;
    color: #858b94;
  }
  .room-settings__pot-chip--active {
    background: #e6e8eb;
    box-shadow: inset 0 0 0 2rpx #b7bcc3;
  }
}
.room-settings__head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-bottom: $space-3;
}
.room-settings__title {
  font-size: $font-md;
  font-weight: $font-weight-semibold;
  color: $color-text-1;
}
.room-settings__group {
  margin-bottom: 24rpx;
  padding: 28rpx 24rpx;
  border-radius: 32rpx;
  background: #fff;
  box-shadow: 0 4rpx 16rpx rgba(0, 0, 0, 0.04);
}
.room-settings__conversion-head,
.room-settings__conversion-line {
  display: flex;
  align-items: center;
  justify-content: space-between;
}
.room-settings__hint {
  display: block;
  margin-top: 6rpx;
  font-size: $font-xs;
  color: $color-text-3;
}
.room-settings__locked {
  font-size: $font-xs;
  color: $color-text-3;
}
.room-settings__conversion-line {
  justify-content: flex-start;
  gap: $space-2;
  margin-top: $space-3;
}
.room-settings__rate-input {
  flex: 1;
  min-width: 0;
  height: 72rpx;
  padding: 0 $space-3;
  box-sizing: border-box;
  border: 2rpx solid $color-border;
  border-radius: $radius-md;
  font-size: $font-base;
  color: $color-text-1;
}
.room-settings__rate-input--locked {
  background: #f2f3f5;
  color: $color-text-3;
}
.room-settings__rate-unit {
  font-size: $font-base;
  color: $color-text-2;
}
.room-settings__rate-confirm {
  padding: $space-2 $space-3;
  font-size: $font-xs;
}
.room-settings__row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: $space-2 0;
}
.room-settings__row--disabled {
  opacity: 0.5;
}
.room-settings__voice-copy {
  flex: 1;
  min-width: 0;
  padding-right: $space-2;
}
.room-settings__row--sub {
  padding-left: $space-4;
}
.room-settings__label {
  font-size: $font-base;
  color: $color-text-1;
}
.voice-control {
  position: relative;
  display: flex;
  flex: none;
}
.voice-control__tap {
  position: absolute;
  top: 0;
  bottom: 0;
  left: 0;
  right: 0;
  z-index: 1;
}
</style>
