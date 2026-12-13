<script setup lang="ts">
import { ref, watch } from 'vue'
import { useCardStore } from '@/stores/card'
import { updateMyProfile } from '@/api/card'
import {
  DEFAULT_PROFILE,
  PROFILE_AVATARS,
  readLanProfile,
  readLocalProfile,
  saveLocalProfile,
  type LocalProfile,
} from '@/utils/profile'
import { isLanOnlyMode } from '@/utils/roomMode'

import { getLanIdentity } from '@/room/lan/identity'
import { saveLanProfile } from '@/room/lan/client'

const props = defineProps<{ visible: boolean; roomMode?: 'lan' | 'server'; roomId?: string }>()
function isLan(): boolean {
  return props.roomMode ? props.roomMode === 'lan' : isLanOnlyMode()
}
const emit = defineEmits<{
  close: []
  saved: [profile: LocalProfile]
}>()

const card = useCardStore()
const draftName = ref(DEFAULT_PROFILE.nickName)
const draftAvatar = ref(DEFAULT_PROFILE.avatarUrl)
const profileSaving = ref(false)

watch(
  () => props.visible,
  (visible) => {
    if (!visible) return
    const profile = isLan()
      ? readLanProfile(getLanIdentity().memberId)
      : readLocalProfile(card.authOpenId)
    draftName.value = profile.nickName
    draftAvatar.value = profile.avatarUrl
  },
)

async function saveProfile(): Promise<void> {
  const nickName = draftName.value.trim()
  if (!nickName) {
    uni.showToast({ title: '昵称不能为空', icon: 'none' })
    return
  }
  if (nickName.length > 12) {
    uni.showToast({ title: '昵称最多 12 个字', icon: 'none' })
    return
  }
  if (profileSaving.value) return
  profileSaving.value = true
  try {
    const profile = { nickName, avatarUrl: draftAvatar.value }
    if (isLan()) await saveLanProfile(profile, props.roomId)
    else {
      await updateMyProfile(profile)
      saveLocalProfile(card.authOpenId, profile)
    }
    emit('saved', profile)
    emit('close')
    uni.showToast({ title: '资料已保存', icon: 'success' })
  } catch (error) {
    if (isLan())
      uni.showToast({
        title: error instanceof Error ? error.message : '资料保存失败',
        icon: 'none',
      })
  } finally {
    profileSaving.value = false
  }
}
</script>

<template>
  <view v-if="props.visible" class="edit-overlay" @tap.self="emit('close')">
    <view class="edit-sheet" @tap.stop>
      <view class="sheet-grab" />
      <text class="edit-title">编辑资料</text>
      <image class="edit-avatar" :src="draftAvatar" mode="aspectFill" />
      <text class="edit-hint">选择头像</text>
      <view class="avatar-choices">
        <image
          v-for="avatar in PROFILE_AVATARS"
          :key="avatar"
          :src="avatar"
          :class="['avatar-choice', { selected: draftAvatar === avatar }]"
          mode="aspectFill"
          @tap="draftAvatar = avatar"
        />
      </view>
      <text class="edit-label">昵称</text>
      <input
        v-model="draftName"
        class="edit-input"
        maxlength="12"
        placeholder="请输入昵称"
        confirm-type="done"
      />
      <view :class="['edit-save', { disabled: profileSaving }]" @tap="saveProfile">{{
        profileSaving ? '保存中…' : '保存'
      }}</view>
    </view>
  </view>
</template>

<style lang="scss" scoped>
.edit-overlay {
  position: fixed;
  left: 0;
  right: 0;
  top: 0;
  bottom: 0;
  z-index: 200;
  background: rgba(0, 0, 0, 0.45);
  display: flex;
  align-items: flex-end;
}
.edit-sheet {
  width: 100%;
  padding: 24rpx 40rpx calc(40rpx + env(safe-area-inset-bottom));
  background: #fff;
  border-radius: 32rpx 32rpx 0 0;
  display: flex;
  flex-direction: column;
  animation: edit-sheet-rise 520ms cubic-bezier(0.22, 0.8, 0.25, 1) both;
}
.sheet-grab {
  align-self: center;
  width: 72rpx;
  height: 8rpx;
  border-radius: 8rpx;
  background: #d9dce2;
  margin-bottom: 26rpx;
}
.edit-title {
  font-size: 34rpx;
  font-weight: 700;
  text-align: center;
}
.edit-avatar {
  align-self: center;
  margin-top: 24rpx;
  width: 152rpx;
  height: 152rpx;
  border-radius: 50%;
  border: 6rpx solid #eaf1fe;
}
.edit-hint {
  margin: 14rpx 0 28rpx;
  text-align: center;
  color: #2b6de8;
  font-size: 24rpx;
}
.avatar-choices {
  display: flex;
  flex-wrap: wrap;
  justify-content: center;
  gap: 16rpx 20rpx;
  margin: 8rpx 0 28rpx;
}
.avatar-choice {
  flex: 0 0 76rpx;
  width: 76rpx;
  height: 76rpx;
  border: 4rpx solid transparent;
  border-radius: 50%;
}
.avatar-choice.selected {
  border-color: #2b6de8;
  box-shadow: 0 0 0 4rpx #eaf1fe;
}
.edit-label {
  font-size: 24rpx;
  color: #8a8f99;
  margin-bottom: 10rpx;
}
.edit-input {
  height: 92rpx;
  padding: 0 28rpx;
  border: 2rpx solid #ebedf2;
  border-radius: 24rpx;
  font-size: 30rpx;
}
.edit-save {
  height: 100rpx;
  margin-top: 32rpx;
  border-radius: 999rpx;
  background: #2b6de8;
  color: #fff;
  font-size: 32rpx;
  font-weight: 700;
  display: flex;
  align-items: center;
  justify-content: center;
  box-shadow: 0 16rpx 40rpx rgba(43, 109, 232, 0.26);
}
.edit-save.disabled {
  opacity: 0.6;
}

@keyframes edit-sheet-rise {
  from {
    transform: translateY(100%);
  }
  to {
    transform: translateY(0);
  }
}
</style>
