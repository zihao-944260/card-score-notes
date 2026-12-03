<script setup lang="ts">
/**
 * MemberRing —— 成员头像环（§8.2）
 * 点头像弹 ClaimSheet 记一笔，from 恒=我
 */
const props = defineProps<{
  members: Array<{ openId: string; nickName: string; avatarUrl?: string; role: string }>
  myOpenId: string
}>()

const emit = defineEmits<{
  select: [member: { openId: string; nickName: string }]
}>()

function onTap(member: { openId: string; nickName: string }): void {
  if (member.openId === props.myOpenId) return // 不能点自己
  emit('select', member)
}
</script>

<template>
  <view class="member-ring">
    <view
      v-for="m in props.members"
      :key="m.openId"
      :class="['member-ring__item', { 'member-ring__item--self': m.openId === props.myOpenId }]"
      @tap="onTap(m)"
    >
      <view :class="['member-ring__avatar', { 'member-ring__avatar--owner': m.role === 'owner' }]">
        <image v-if="m.avatarUrl" :src="m.avatarUrl" class="member-ring__img" mode="aspectFill" />
        <text v-else class="member-ring__initial">{{ m.nickName ? m.nickName[0] : '?' }}</text>
        <view v-if="m.role === 'owner'" class="member-ring__badge"><text class="member-ring__badge-text">主</text></view>
      </view>
      <text class="member-ring__name">{{ m.nickName || '未知' }}</text>
    </view>
  </view>
</template>

<style lang="scss" scoped>
.member-ring {
  display: flex;
  flex-direction: row;
  flex-wrap: wrap;
  gap: $space-4;
  justify-content: center;
  padding: $space-3;
}

.member-ring__item {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: $space-1;
  width: 120rpx;
}

.member-ring__item--self {
  opacity: 0.5;
}

.member-ring__avatar {
  position: relative;
  width: $avatar-md;
  height: $avatar-md;
  border-radius: 50%;
  background-color: $color-fill;
  display: flex;
  align-items: center;
  justify-content: center;
  overflow: hidden;
}

.member-ring__avatar--owner {
  border: 4rpx solid $color-primary;
}

.member-ring__img {
  width: 100%;
  height: 100%;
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
  font-size: $font-xs;
  color: $color-text-2;
  @include ellipsis;
  max-width: 120rpx;
  text-align: center;
}
</style>
