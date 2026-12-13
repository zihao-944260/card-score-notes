<script setup lang="ts">
import BaseIcon from '@/components/base/BaseIcon/index.vue'
/**
 * ClaimSheet —— 记分录入面板（§8.2）
 * 选对象（已固定 by MemberRing tap）+ 金额输入 + 备注
 * from 恒=我（仅本人支出，§2.3）
 */
import { ref, computed, watch } from 'vue'
import { createClaim } from '@/api/card'
import BasePopup from '@/components/base/BasePopup/index.vue'
import { genClientToken } from '@/utils/clientToken'
import { sendLanCommand } from '@/room/lan/client'

const props = defineProps<{
  visible: boolean
  targetMember: { openId: string; nickName: string; avatarUrl?: string } | null
  roomId: string
  mode?: 'server' | 'lan'
}>()

const emit = defineEmits<{
  close: []
  success: [seq: number]
}>()

const amount = ref('')
const note = ref('')
const submitting = ref(false)
const quickAmounts = ref([1, 5, 10, 20, 50])
const editingQuickAmounts = ref(false)

watch(
  () => props.visible,
  (v) => {
    if (!v) return
    amount.value = ''
    note.value = ''
    editingQuickAmounts.value = false
  },
)

const amountCent = computed(() => {
  const n = Number(amount.value)
  if (isNaN(n) || n <= 0) return 0
  return Math.trunc(n)
})

function setAmount(value: string | number): void {
  amount.value = String(value).replace(/\D/g, '').slice(0, 6)
}

function onAmountInput(event: Event): void {
  const detail = (event as Event & { detail?: { value?: string } }).detail
  setAmount(detail?.value ?? '')
}

function onQuickAmountInput(event: Event, index: number): void {
  const detail = (event as Event & { detail?: { value?: string } }).detail
  const value = String(detail?.value ?? '')
    .replace(/\D/g, '')
    .slice(0, 5)
  quickAmounts.value[index] = value ? Number(value) : 0
}

function toggleQuickAmountEditing(): void {
  if (editingQuickAmounts.value) {
    const defaults = [1, 5, 10, 20, 50]
    quickAmounts.value = quickAmounts.value.map((value, index) =>
      Number.isInteger(value) && value > 0 ? value : defaults[index],
    )
  }
  editingQuickAmounts.value = !editingQuickAmounts.value
}

async function onSubmit(): Promise<void> {
  if (amountCent.value <= 0 || !props.targetMember || !props.roomId || submitting.value) return
  submitting.value = true
  try {
    const clientToken = genClientToken()
    if (props.mode === 'lan') {
      await sendLanCommand(props.roomId, {
        kind: 'claim',
        toMemberId: props.targetMember.openId,
        amountCent: amountCent.value,
        note: note.value || undefined,
      })
      emit('success', 0)
    } else {
      const res = await createClaim(props.roomId, {
        toOpenId: props.targetMember.openId,
        amountCent: amountCent.value,
        note: note.value || undefined,
        clientToken,
      })
      emit('success', res.seq)
    }
    emit('close')
  } catch {
    // ApiError 已 toast
  } finally {
    submitting.value = false
  }
}
</script>

<template>
  <BasePopup :visible="props.visible" position="bottom" @close="emit('close')">
    <view class="claim-sheet">
      <view class="claim-sheet__grab" />
      <view class="claim-sheet__target">
        <text class="claim-sheet__target-label">我</text>
        <BaseIcon class="claim-sheet__target-arrow" name="arrow-right" />
        <image
          v-if="props.targetMember?.avatarUrl"
          :src="props.targetMember.avatarUrl"
          mode="aspectFill"
        />
        <view v-else class="claim-sheet__target-avatar">{{
          props.targetMember?.nickName?.slice(0, 1) || '?'
        }}</view>
        <text class="claim-sheet__target-name">{{ props.targetMember?.nickName || '' }}</text>
        <text class="claim-sheet__target-label">转积分</text>
      </view>
      <view class="claim-sheet__amount-display">
        <text>积分</text>
        <view class="claim-sheet__amount-entry">
          <input
            class="claim-sheet__amount-input"
            type="number"
            :value="amount"
            maxlength="6"
            confirm-type="done"
            placeholder="输入积分"
            placeholder-style="color:#b5bac4;font-size:32rpx;font-weight:400"
            @input="onAmountInput"
          />
          <text class="small-text">积分</text>
        </view>
      </view>
      <view class="claim-sheet__quick-head">
        <text>快捷积分</text>
        <text class="claim-sheet__edit-toggle" @tap="toggleQuickAmountEditing">{{
          editingQuickAmounts ? '完成' : '编辑金额'
        }}</text>
      </view>
      <view class="claim-sheet__quick">
        <view
          v-for="(n, index) in quickAmounts"
          :key="index"
          :class="['claim-sheet__quick-item', { editing: editingQuickAmounts }]"
          @tap="!editingQuickAmounts && setAmount(n)"
        >
          <input
            v-if="editingQuickAmounts"
            type="number"
            :value="n || ''"
            maxlength="5"
            confirm-type="done"
            @input="onQuickAmountInput($event, index)"
          />
          <text v-else>{{ n }}</text>
        </view>
      </view>
      <view class="claim-sheet__note-row"
        ><text>✎</text
        ><input
          v-model="note"
          class="claim-sheet__note"
          placeholder="备注（选填，如：自摸清一色）"
          maxlength="30"
      /></view>
      <view
        :class="[
          'claim-sheet__confirm',
          { 'claim-sheet__confirm--disabled': amountCent <= 0 || submitting },
        ]"
        @tap="onSubmit"
        ><BaseIcon name="check" tone="white" />　{{ submitting ? '提交中…' : '确认转积分' }}</view
      >
    </view>
  </BasePopup>
</template>

<style lang="scss" scoped>
:deep(.base-popup__panel) {
  padding: 0;
  border-radius: 40rpx 40rpx 0 0;
}
.claim-sheet {
  display: flex;
  flex-direction: column;
  gap: 20rpx;
  padding: 24rpx 32rpx calc(24rpx + env(safe-area-inset-bottom));
}
.claim-sheet__grab {
  align-self: center;
  width: 72rpx;
  height: 8rpx;
  border-radius: 8rpx;
  background: #d9dce2;
  margin-bottom: 4rpx;
}
.claim-sheet__target {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 18rpx;
  padding: 8rpx 0 14rpx;
}
.claim-sheet__target-label {
  font-size: 24rpx;
  color: #8a8f99;
}
.claim-sheet__target-arrow {
  font-size: 28rpx;
  color: #8a8f99;
}
.claim-sheet__target image,
.claim-sheet__target-avatar {
  width: 88rpx;
  height: 88rpx;
  border-radius: 50%;
  object-fit: cover;
}
.claim-sheet__target-avatar {
  display: flex;
  align-items: center;
  justify-content: center;
  background: #eaf1fe;
  color: #2b6de8;
  font-size: 32rpx;
}
.claim-sheet__target-name {
  font-size: 30rpx;
  font-weight: 600;
  color: #1a1d24;
}
.claim-sheet__amount-display {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 16rpx 28rpx;
  border-radius: 24rpx;
  background: #f7f8fa;
}
.claim-sheet__amount-display > text {
  font-size: 24rpx;
  color: #8a8f99;
}
.claim-sheet__amount-entry {
  display: flex;
  align-items: center;
  gap: 10rpx;
}
.claim-sheet__amount-input {
  @include score-number;
  width: 260rpx;
  height: 64rpx;
  text-align: right;
  font-size: 48rpx;
  font-variant-numeric: tabular-nums;
  color: #1a1d24;
}
.claim-sheet__amount-display .small-text {
  font-size: 22rpx;
  font-weight: 400;
  color: #8a8f99;
}
.claim-sheet__quick-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  font-size: 22rpx;
  color: #8a8f99;
}
.claim-sheet__edit-toggle {
  color: #2b6de8;
  font-size: 22rpx;
}
.claim-sheet__quick {
  display: flex;
  gap: 10rpx;
  width: 100%;
}
.claim-sheet__quick-item {
  @include score-number;
  flex: 1;
  min-width: 0;
  height: 68rpx;
  border-radius: 20rpx;
  background: #eaf1fe;
  color: #2b6de8;
  display: flex;
  align-items: center;
  justify-content: center;
  text-align: center;
  font-size: 24rpx;
}
.claim-sheet__quick-item.editing {
  background: #f2f3f5;
  border: 2rpx solid #dce5f8;
  box-sizing: border-box;
}
.claim-sheet__quick-item input {
  @include score-number;
  width: 100%;
  height: 100%;
  text-align: center;
  color: #2b6de8;
  font-size: 24rpx;
}
.claim-sheet__note-row {
  display: flex;
  align-items: center;
  gap: 12rpx;
  padding: 0 20rpx;
  border: 2rpx solid #ebedf2;
  border-radius: 20rpx;
}
.claim-sheet__note {
  flex: 1;
  height: 76rpx;
  font-size: 24rpx;
  color: #1a1d24;
}
.claim-sheet__confirm {
  height: 92rpx;
  border-radius: 999rpx;
  background: #2b6de8;
  color: #fff;
  display: flex;
  align-items: center;
  justify-content: center;
  font-size: 30rpx;
  font-weight: 700;
  box-shadow: 0 12rpx 32rpx rgba(43, 109, 232, 0.25);
}
.claim-sheet__confirm--disabled {
  background: #bac9e6;
  box-shadow: none;
}
</style>
