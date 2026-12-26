<script setup lang="ts">
import { computed } from 'vue'

/**
 * MemberRing —— 成员头像环（§8.2）
 * 点头像弹 ClaimSheet 记一笔，from 恒=我
 */
const props = defineProps<{
  members: Array<{ openId: string; nickName: string; avatarUrl?: string; role: string }>
  myOpenId: string
  balances?: Array<{ openId: string; netCent: number }>
}>()

const orderedMembers = computed(() => {
  const current = props.members.find((member) => member.openId === props.myOpenId)
  const others = props.members
    .filter((member) => member.openId !== props.myOpenId)
    .sort((a, b) => netFor(b.openId) - netFor(a.openId))
  if (current) others.unshift(current)
  return others.slice(0, 8)
})

// 保持节点按房间原序渲染，只更新位移，让连续记分时的过渡从当前位置接续。
const positionedMembers = computed(() => {
  const ranks = new Map(orderedMembers.value.map((member, rank) => [member.openId, rank]))
  return props.members
    .filter((member) => ranks.has(member.openId))
    .map((member, index) => {
      const rank = ranks.get(member.openId)!
      const x = (rank % 4) - (index % 4)
      const y = Math.floor(rank / 4) - Math.floor(index / 4)
      return { ...member, transform: `translate(${x * 100}%, ${y * 100}%)` }
    })
})

function netFor(openId: string): number {
  return props.balances?.find((balance) => balance.openId === openId)?.netCent ?? 0
}

const emit = defineEmits<{
  select: [member: { openId: string; nickName: string }]
  edit: []
}>()

function onTap(member: { openId: string; nickName: string }): void {
  if (member.openId === props.myOpenId) {
    emit('edit')
    return
  }
  emit('select', member)
}
</script>

<template>
  <view class="member-ring">
    <view
      v-for="m in positionedMembers"
      :key="m.openId"
      :style="{ transform: m.transform }"
      :class="['member-ring__item', { 'member-ring__item--self': m.openId === props.myOpenId }]"
      @tap="onTap(m)"
    >
      <view
        :class="[
          'member-ring__avatar',
          {
            'member-ring__avatar--self': m.openId === props.myOpenId,
            'member-ring__avatar--fake': m.role === 'fake',
          },
        ]"
      >
        <text
          v-if="m.role === 'fake' || m.openId === props.myOpenId"
          :class="['member-ring__tag', { 'member-ring__tag--fake': m.role === 'fake' }]"
          >{{ m.role === 'fake' ? '假' : '我' }}</text
        >
        <image v-if="m.avatarUrl" :src="m.avatarUrl" class="member-ring__img" mode="aspectFill" />
        <text v-else class="member-ring__fallback">{{ (m.nickName || '?').slice(0, 1) }}</text>
        <view v-if="m.openId !== props.myOpenId" class="member-ring__plus">⇄</view>
      </view>
      <text class="member-ring__name">{{ m.nickName || '未知' }}</text>
      <text
        :class="[
          'member-ring__net',
          netFor(m.openId) > 0 ? 'pos' : netFor(m.openId) < 0 ? 'neg' : 'zero',
        ]"
        >{{ netFor(m.openId) > 0 ? '+' : '' }}{{ netFor(m.openId) }}</text
      >
    </view>
  </view>
</template>

<style lang="scss" scoped>
.member-ring {
  display: flex;
  flex-direction: row;
  flex-wrap: wrap;
  justify-content: flex-start;
  padding: 7rpx 18rpx 13rpx;
}

.member-ring__item {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: $space-1;
  // 行距计入成员自身高度，跨行移动 100% 正好是一行。
  padding: 15rpx 0;
  transition: transform 320ms cubic-bezier(0.22, 0.8, 0.3, 1);
  width: 25%;
  flex: 0 0 25%;
  box-sizing: border-box;
}

.member-ring__item--self {
  opacity: 1;
}

.member-ring__avatar {
  position: relative;
  width: 108rpx;
  height: 108rpx;
  border-radius: 50%;
  border: 4rpx solid #fff;
  background-color: $color-fill;
  box-shadow: 0 4rpx 16rpx rgba(26, 29, 36, 0.12);
  display: flex;
  align-items: center;
  justify-content: center;
  overflow: visible;
}

.member-ring__avatar--owner {
  border: 4rpx solid $color-primary;
}
.member-ring__avatar--self {
  border: 4rpx solid #2b6de8;
}
.member-ring__avatar--fake {
  border: 4rpx solid #e8544b;
}
.member-ring__tag {
  position: absolute;
  left: 50%;
  top: -14rpx;
  z-index: 2;
  transform: translateX(-50%);
  padding: 2rpx 12rpx;
  border-radius: 12rpx;
  background: #2b6de8;
  color: #fff;
  font-size: 18rpx;
  font-weight: 600;
  white-space: nowrap;
}
.member-ring__tag--fake {
  padding-left: 20rpx;
  padding-right: 20rpx;
  background: #e8544b;
}
.member-ring__plus {
  position: absolute;
  right: -4rpx;
  bottom: -4rpx;
  width: 40rpx;
  height: 40rpx;
  border: 4rpx solid #fff;
  border-radius: 50%;
  background: #2b6de8;
  color: #fff;
  display: flex;
  align-items: center;
  justify-content: center;
  font-size: 21rpx;
  font-weight: 700;
  line-height: 1;
}

.member-ring__img {
  width: 100%;
  height: 100%;
  border-radius: 50%;
}

.member-ring__initial {
  font-size: $font-md;
  font-weight: $font-weight-semibold;
  color: $color-text-2;
}

.member-ring__badge {
  position: absolute;
  top: -4rpx;
  right: -4rpx;
  width: 32rpx;
  height: 32rpx;
  border-radius: 50%;
  background-color: $color-primary;
  display: flex;
  align-items: center;
  justify-content: center;
}

.member-ring__badge-text {
  font-size: 18rpx;
  color: #fff;
  font-weight: $font-weight-bold;
}

.member-ring__name {
  line-height: 34rpx;
  font-size: 24rpx;
  color: $color-text-2;
  @include ellipsis;
  max-width: 120rpx;
  text-align: center;
}

.member-ring__net {
  @include score-number;
  line-height: 40rpx;
  white-space: nowrap;
  font-size: 28rpx;
  font-variant-numeric: tabular-nums;
}
.member-ring__net.pos {
  color: #2bb673;
}
.member-ring__net.neg {
  color: #e8544b;
}
.member-ring__net.zero {
  color: #8a8f99;
}
</style>
