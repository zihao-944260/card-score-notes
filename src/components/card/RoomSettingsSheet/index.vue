<script setup lang="ts">
/**
 * RoomSettingsSheet —— 房间设置浮层（§8.4，本设备本地偏好）
 * 转送提醒（语音+震动子项）
 */
import { computed, ref, watch } from 'vue'
import { useCardStore, DEFAULT_SETTINGS } from '@/stores/card'
import { setRoomConversionRate } from '@/api/card'
import BasePopup from '@/components/base/BasePopup/index.vue'
import BaseButton from '@/components/base/BaseButton/index.vue'

const props = withDefaults(
  defineProps<{
    visible: boolean
    roomId?: string
    canEditConversionRate?: boolean
    conversionRate?: number
    conversionRateLocked?: boolean
  }>(),
  {
    roomId: undefined,
    canEditConversionRate: false,
    conversionRate: 1,
    conversionRateLocked: false,
  },
)
const emit = defineEmits<{ close: [] }>()

const card = useCardStore()
const roomRate = computed(() => props.conversionRate ?? card.currentRoom?.conversionRate ?? 1)
const roomRateLocked = computed(
  () => props.conversionRateLocked || card.currentRoom?.conversionRateLocked === true,
)
const rateInput = ref(String(roomRate.value))

watch(roomRate, (value) => {
  rateInput.value = String(value)
})

function switchVal(e: unknown): boolean {
  return !!(e as { detail?: { value?: boolean } }).detail?.value
}

function onToggle(key: 'transferReminder', value: boolean): void {
  card.updateSettings({ [key]: value })
}

function onToggleSub(key: 'transferVibrate', value: boolean): void {
  card.updateSettings({ [key]: value })
}

function onRateInput(e: unknown): void {
  if (roomRateLocked.value) return
  const value = String((e as { detail?: { value?: string } }).detail?.value ?? '')
  rateInput.value = value.replace(/\D/g, '')
}

function confirmRate(): void {
  const rate = Number(rateInput.value)
  if (!Number.isInteger(rate) || rate <= 0) {
    uni.showToast({ title: '请输入大于 0 的整数', icon: 'none' })
    return
  }
  if (!props.roomId) return
  setRoomConversionRate(props.roomId, rate)
    .then(() => {
      if (card.currentRoom && card.currentRoom.roomId === props.roomId) {
        card.currentRoom.conversionRate = rate
        card.currentRoom.conversionRateLocked = true
        card.lastKnownVersion += 1
      }
    })
    .catch(() => {})
}

function onReset(): void {
  card.updateSettings({
    ...DEFAULT_SETTINGS,
    conversionRate: card.settings.conversionRate,
    conversionRateLocked: card.settings.conversionRateLocked,
  })
}
</script>

<template>
  <BasePopup :visible="props.visible" position="bottom" @close="emit('close')">
    <view class="room-settings">
      <view class="room-settings__head">
        <text class="room-settings__title">房间设置</text>
        <text class="room-settings__reset" @tap="onReset">恢复默认</text>
      </view>

      <!-- 转送提醒 -->
      <view class="room-settings__group">
        <view class="room-settings__row">
          <text class="room-settings__label">转送提醒（有人给我转积分）</text>
          <switch
            :checked="card.settings.transferReminder"
            color="#2b6de8"
            @change="onToggle('transferReminder', switchVal($event))"
          />
        </view>
        <view v-if="card.settings.transferReminder" class="room-settings__subs">
          <view class="room-settings__row room-settings__row--sub room-settings__row--disabled">
            <text class="room-settings__label">语音播报（暂不可用）</text>
            <switch :checked="card.settings.transferVoice" :disabled="true" color="#2b6de8" />
          </view>
          <view class="room-settings__row room-settings__row--sub">
            <text class="room-settings__label">震动</text>
            <switch
              :checked="card.settings.transferVibrate"
              color="#2b6de8"
              @change="onToggleSub('transferVibrate', switchVal($event))"
            />
          </view>
        </view>
      </view>

      <view v-if="props.roomId" class="room-settings__group room-settings__conversion">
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
              'room-settings__rate-input--locked': roomRateLocked || !props.canEditConversionRate,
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

      <BaseButton class="room-settings__close" @tap="emit('close')">
        <text class="room-settings__close-text">完成</text>
      </BaseButton>
    </view>
  </BasePopup>
</template>

<style lang="scss" scoped>
.room-settings {
  display: flex;
  flex-direction: column;
  gap: $space-3;
}

.room-settings__head {
  display: flex;
  align-items: center;
  justify-content: space-between;
}

.room-settings__title {
  font-size: $font-md;
  font-weight: $font-weight-semibold;
  color: $color-text-1;
}

.room-settings__reset {
  font-size: $font-xs;
  color: $color-primary;
}

.room-settings__group {
  background-color: $color-bg-card;
  border-radius: $radius-md;
  padding: $space-2 $space-3;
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
  border-color: #e5e7eb;
}

.room-settings__rate-unit {
  font-size: $font-base;
  color: $color-text-2;
}

.room-settings__rate-confirm {
  flex: none;
  min-width: 150rpx;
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

.room-settings__row--sub {
  padding-left: $space-4;
}

.room-settings__label {
  font-size: $font-base;
  color: $color-text-1;
}

.room-settings__close {
  margin-top: $space-2;
}

.room-settings__close-text {
  font-size: $font-base;
}
</style>
