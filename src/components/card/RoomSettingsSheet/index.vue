<script setup lang="ts">
/**
 * RoomSettingsSheet —— 房间设置浮层（§8.4，本设备本地偏好）
 * 转送提醒（语音+震动子项）
 */
import { useCardStore, DEFAULT_SETTINGS } from '@/stores/card'
import BasePopup from '@/components/base/BasePopup/index.vue'
import BaseButton from '@/components/base/BaseButton/index.vue'

const props = defineProps<{ visible: boolean }>()
const emit = defineEmits<{ close: [] }>()

const card = useCardStore()

function switchVal(e: unknown): boolean {
  return !!(e as { detail?: { value?: boolean } }).detail?.value
}

function onToggle(key: 'transferReminder', value: boolean): void {
  card.updateSettings({ [key]: value })
}

function onToggleSub(key: 'transferVibrate', value: boolean): void {
  card.updateSettings({ [key]: value })
}

function onReset(): void {
  card.updateSettings({ ...DEFAULT_SETTINGS })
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
            <switch
              :checked="card.settings.transferVoice"
              :disabled="true"
              color="#2b6de8"
            />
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
