<script setup lang="ts">
import { computed, getCurrentInstance, onBeforeUnmount, ref } from 'vue'
import BaseIcon from '@/components/base/BaseIcon/index.vue'
import type { ClaimFilter } from '@/api/card'

interface FilterMember {
  openId: string
  nickName: string
  avatarUrl?: string
}

const props = defineProps<{
  flush?: boolean
  filter: ClaimFilter
  members: FilterMember[]
  myOpenId: string
}>()

const emit = defineEmits<{ change: [filter: ClaimFilter] }>()
const instance = getCurrentInstance()
const menuMounted = ref(false)
const expanded = ref(false)
const transitionMs = 180
let animationTimer: ReturnType<typeof setTimeout>
onBeforeUnmount(() => clearTimeout(animationTimer))
const menuStyle = ref('')
const menuHeight = ref(0)
const peers = computed(() => props.members.filter((member) => member.openId !== props.myOpenId))
const label = computed(() => {
  const filter = props.filter
  if (filter.scope === 'related') return '和我有关'
  if (filter.scope === 'peer') {
    const peer = peers.value.find((member) => member.openId === filter.peerOpenId)
    return peer ? `我和${peer.nickName || '未命名用户'}` : '选择用户'
  }
  return '全部'
})

function selected(filter: ClaimFilter): boolean {
  if (props.filter.scope !== filter.scope) return false
  return (
    filter.scope !== 'peer' ||
    (props.filter.scope === 'peer' && props.filter.peerOpenId === filter.peerOpenId)
  )
}

function choose(filter: ClaimFilter): void {
  if (!expanded.value) return
  closeMenu()
  emit('change', filter)
}

function closeMenu(): void {
  clearTimeout(animationTimer)
  expanded.value = false
  animationTimer = setTimeout(() => {
    menuMounted.value = false
  }, transitionMs)
}

function toggle(): void {
  if (menuMounted.value) {
    closeMenu()
    return
  }
  if (!instance?.proxy) return
  uni
    .createSelectorQuery()
    .in(instance.proxy)
    .select('.claim-filter-select__trigger')
    .boundingClientRect((result) => {
      const rect = Array.isArray(result) ? result[0] : result
      if (!rect || rect.top == null || rect.bottom == null) return
      const { windowHeight } = uni.getWindowInfo()
      const gap = uni.upx2px(8)
      const below = windowHeight - rect.bottom - gap
      const above = rect.top - gap
      const fullHeight = (peers.value.length + 2) * uni.upx2px(72) + 2
      const openAbove = below < fullHeight && above > below
      menuHeight.value = Math.min(fullHeight, openAbove ? above : below)
      const anchor = openAbove ? `bottom:${windowHeight - above}px` : `top:${rect.bottom + gap}px`
      menuStyle.value = `${anchor};left:${rect.left}px;width:${rect.width}px;transition-duration:${transitionMs}ms`
      clearTimeout(animationTimer)
      menuMounted.value = true
      animationTimer = setTimeout(() => {
        expanded.value = true
      }, 32)
    })
    .exec()
}
</script>

<template>
  <view :class="{ 'claim-filter-select--inset': !props.flush }">
    <view class="claim-filter-select__trigger" @click.stop="toggle">
      <text class="claim-filter-select__label">筛选：{{ label }}</text>
      <BaseIcon
        name="chevron-right"
        tone="muted"
        :class="['claim-filter-select__arrow', { 'claim-filter-select__arrow--open': expanded }]"
      />
    </view>
    <root-portal v-if="menuMounted">
      <view class="claim-filter-select__backdrop" @tap="closeMenu" @touchmove.stop.prevent />
      <scroll-view
        scroll-y
        class="claim-filter-select__dropdown"
        :style="`${menuStyle};height:${expanded ? menuHeight : 0}px`"
      >
        <view
          :class="[
            'claim-filter-select__option',
            { 'claim-filter-select__option--selected': selected({ scope: 'all' }) },
          ]"
          @click.stop="choose({ scope: 'all' })"
        >
          <text>全部</text>
          <BaseIcon v-if="selected({ scope: 'all' })" name="check" tone="primary" />
        </view>
        <view
          :class="[
            'claim-filter-select__option',
            { 'claim-filter-select__option--selected': selected({ scope: 'related' }) },
          ]"
          @click.stop="choose({ scope: 'related' })"
        >
          <text>和我有关</text>
          <BaseIcon v-if="selected({ scope: 'related' })" name="check" tone="primary" />
        </view>
        <view
          v-for="member in peers"
          :key="member.openId"
          :class="[
            'claim-filter-select__option',
            {
              'claim-filter-select__option--selected': selected({
                scope: 'peer',
                peerOpenId: member.openId,
              }),
            },
          ]"
          @click.stop="choose({ scope: 'peer', peerOpenId: member.openId })"
        >
          <view class="claim-filter-select__user">
            <image v-if="member.avatarUrl" :src="member.avatarUrl" mode="aspectFill" />
            <view v-else class="claim-filter-select__avatar-fallback">{{
              (member.nickName || '?').slice(0, 1)
            }}</view>
            <text>我和{{ member.nickName || '未命名用户' }}</text>
          </view>
          <BaseIcon
            v-if="selected({ scope: 'peer', peerOpenId: member.openId })"
            name="check"
            tone="primary"
          />
        </view>
      </scroll-view>
    </root-portal>
  </view>
</template>

<style lang="scss" scoped>
.claim-filter-select--inset {
  margin: $space-1 $space-3-half $space-2;
}
.claim-filter-select__trigger {
  display: flex;
  align-items: center;
  justify-content: space-between;
  min-height: 72rpx;
  box-sizing: border-box;
  padding: 0 $space-2-half;
  border: 1rpx solid #e1e6ef;
  border-radius: $radius-panel;
  background: #f8faff;
  transition:
    border-color 0.2s ease,
    background-color 0.2s ease;
}
.claim-filter-select__label {
  font-size: $font-caption;
  line-height: 1.4;
  color: #3f4655;
}
.claim-filter-select__arrow {
  width: 28rpx;
  height: 28rpx;
  margin-left: $space-2;
  transition: transform 0.2s ease;
}
.claim-filter-select__arrow--open {
  transform: rotate(90deg);
}
.claim-filter-select__backdrop {
  position: fixed;
  top: 0;
  bottom: 0;
  left: 0;
  right: 0;
}
.claim-filter-select__dropdown {
  transition-property: height;
  transition-timing-function: ease-out;
  position: fixed;
  box-sizing: border-box;
  overflow: hidden;
  border: 1rpx solid #dfe5ee;
  border-radius: $radius-panel;
  background: $color-bg-card;
  box-shadow: 0 14rpx 36rpx rgba(26, 29, 36, 0.14);
}
.claim-filter-select__option {
  display: flex;
  align-items: center;
  justify-content: space-between;
  min-height: 72rpx;
  padding: $space-1-half $space-2-half;
  box-sizing: border-box;
  color: $color-text-1;
  font-size: $font-caption;
}
.claim-filter-select__option + .claim-filter-select__option {
  border-top: 1rpx solid #edf0f5;
}
.claim-filter-select__option--selected {
  background: #eef4ff;
  color: $color-primary;
  font-weight: $font-weight-semibold;
}
.claim-filter-select__option image,
.claim-filter-select__option .base-icon {
  width: 30rpx;
  height: 30rpx;
}
.claim-filter-select__user {
  display: flex;
  align-items: center;
  gap: 14rpx;
}
.claim-filter-select__user image,
.claim-filter-select__avatar-fallback {
  width: 42rpx;
  height: 42rpx;
  border-radius: 50%;
  object-fit: cover;
}
.claim-filter-select__avatar-fallback {
  display: flex;
  align-items: center;
  justify-content: center;
  background: $color-primary-light;
  color: $color-primary;
  font-size: $font-tiny;
}
</style>
