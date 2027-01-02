<script setup lang="ts">
import { computed } from 'vue'
import BaseIcon from '@/components/base/BaseIcon/index.vue'
import { cardFaceAt } from '@/constants/playingCard'
import { formatDateTime, formatScore } from '@/utils/format'

const props = defineProps<{
  index: number
  roomId: string
  title: string
  at: string
  memberCount: number
  net: number | null
  note?: string
}>()
const emit = defineEmits<{ open: [] }>()
const face = computed(() => cardFaceAt(props.index))
function notePreview(text: string) {
  return text.replace(/[\r\n]+/g, ' ')
}
function gameTimeLabel(iso: string): string {
  const date = new Date(iso)
  const now = new Date()
  if (date.toDateString() === now.toDateString()) {
    return `今天 ${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`
  }
  return formatDateTime(iso)
}
</script>
<template>
  <view class="game-row card" hover-class="game-row-hover" @tap="emit('open')">
    <view class="game-top"
      ><view :class="['playing-card', face.red ? 'red' : '']"
        ><text>{{ face.rank }}</text
        ><text>{{ face.suit }}</text
        ><text class="bold">{{ face.suit }}</text></view
      >
      <view class="game-main"
        ><text class="game-name">{{ title || roomId }}</text
        ><text class="game-meta">{{ gameTimeLabel(at) }}　|　{{ memberCount }} 人</text></view
      >
      <text v-if="net === null" class="result-badge active">进行中</text>
      <view v-else class="game-side"
        ><text :class="['game-net', net > 0 ? 'pos' : net < 0 ? 'neg' : 'zero']">{{
          formatScore(net)
        }}</text
        ><text :class="['result-badge', net > 0 ? 'win' : net < 0 ? 'lose' : 'draw']">{{
          net > 0 ? '赢' : net < 0 ? '输' : '平'
        }}</text>
      </view>
      <BaseIcon class="chevron" name="chevron-right" tone="muted"
    /></view>
    <view v-if="note" class="excerpt"
      ><image src="/static/icons/note-edit.svg" class="note-icon" /><text class="summary-text">{{
        notePreview(note)
      }}</text></view
    >
  </view>
</template>
<style lang="scss" scoped>
.game-row.card {
  @include card;
  padding: $card-compact-padding;
  margin-bottom: $card-gap;
}
.result-badge.active {
  color: $color-primary;
  background: $color-primary-light;
}
.excerpt {
  display: flex;
  align-items: center;
  border-top: 1px dashed $color-border;
  margin-top: 18rpx;
  padding-top: 16rpx;
}
.note-icon {
  width: 28rpx;
  height: 28rpx;
  margin-right: 10rpx;
}
.summary-text {
  flex: 1;
  min-width: 0;
  font-size: 26rpx;
  color: $color-text-2;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.game-top {
  display: flex;
  align-items: center;
  gap: $space-2-half;
}

/* 按下反馈：整行轻微下沉，与 BaseTabBar/Navbar 的 hover-class 语言一致 */
.game-row.game-row-hover {
  background: $color-fill-light;
  box-shadow: 0 2rpx 8rpx rgba(26, 29, 36, 0.03);
}

.playing-card {
  position: relative;
  flex: none;
  width: 56rpx;
  height: 82rpx;
  border: 2rpx solid $color-text-1;
  border-radius: $radius-badge;
  color: $color-text-1;
  background: $color-bg-card;
  padding: 5rpx 6rpx;
  font-family: Georgia, serif;
  box-shadow: 0 4rpx 10rpx rgba(26, 29, 36, 0.1);
}

.playing-card.red {
  color: $color-danger;
  border-color: $color-danger;
}

.playing-card text:first-child {
  display: block;
  font-size: $font-micro;
  font-weight: $font-weight-bold;
  line-height: 1;
}

.playing-card text:nth-child(2) {
  display: block;
  font-size: 14rpx;
  line-height: 1;
}

.playing-card .bold {
  position: absolute;
  right: 5rpx;
  bottom: 3rpx;
  font-size: $font-xs;
}

.game-main {
  flex: 1;
  min-width: 0;
}

.game-name {
  @include card-title;
  display: block;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.game-meta {
  display: block;
  margin-top: 10rpx;
  font-size: $font-xs;
  color: $color-text-3;
}

.game-side {
  flex: none;
  text-align: right;
}

.game-net {
  @include score-number;
  display: block;
  font-size: $font-section;
  font-variant-numeric: tabular-nums;
}

.game-net.pos {
  color: $color-agree;
}

.game-net.neg {
  color: $color-danger;
}

.game-net.zero {
  color: $color-text-3;
}

.result-badge {
  display: inline-block;
  margin-top: 6rpx;
  padding: 2rpx $space-2;
  border-radius: $radius-badge;
  font-size: $font-xs;
  font-weight: $font-weight-semibold;
}

.result-badge.win {
  background: $color-agree-light;
  color: $color-agree;
}

.result-badge.lose {
  background: $color-danger-light;
  color: $color-danger;
}

.result-badge.draw {
  background: $color-fill;
  color: $color-text-2;
}
</style>
