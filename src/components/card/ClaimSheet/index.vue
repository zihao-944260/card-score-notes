<script setup lang="ts">
import BaseIcon from '@/components/base/BaseIcon/index.vue'
/**
 * ClaimSheet —— 记分录入面板（§8.2）
 * 选对象（已固定 by MemberRing tap）+ 金额输入 + 备注
 * from 恒=我（仅本人支出，§2.3）
 */
import { ref, computed, watch } from 'vue'
import { useCardStore } from '@/stores/card'
import BasePopup from '@/components/base/BasePopup/index.vue'
import { submitClaim, isPendingClaim } from '@/room/submitClaim'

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

const card = useCardStore()
const payment = computed(() => ({
  mode: props.mode ?? 'server',
  roomId: props.roomId,
  from: card.authOpenId,
  toOpenId: props.targetMember?.openId ?? '',
  amountCent: amountCent.value,
  note: note.value || undefined,
}))
const retrying = computed(() => isPendingClaim(payment.value))

async function onSubmit(): Promise<void> {
  if (amountCent.value <= 0 || !props.targetMember || !props.roomId || submitting.value) return
  submitting.value = true
  try {
    const seq = await submitClaim(payment.value)
    emit('success', seq)
    emit('close')
  } catch (error) {
    uni.showToast({
      title: error instanceof Error ? error.message : '记分失败，请重试',
      icon: 'none',
    })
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
        ><BaseIcon name="check" tone="white" />　{{
          submitting ? '提交中…' : retrying ? '重试上一笔' : '确认转积分'
        }}</view
      >
    </view>
  </BasePopup>
</template>

<style lang="scss" scoped>
.claim-sheet {
  display: flex;
  flex-direction: column;
  gap: $popup-gap;
}
.claim-sheet__grab {
  @include popup-grip;
}
.claim-sheet__target {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 18rpx;
  padding: $space-1 0 14rpx;
}
.claim-sheet__target-label {
  font-size: $font-caption;
  color: $color-text-3;
}
.claim-sheet__target-arrow {
  font-size: $font-body;
  color: $color-text-3;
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
  background: $color-primary-light;
  color: $color-primary;
  font-size: $font-action;
}
.claim-sheet__target-name {
  font-size: $font-base;
  font-weight: $font-weight-semibold;
  color: $color-text-1;
}
.claim-sheet__amount-display {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: $space-2 $space-3-half;
  border-radius: $radius-lg;
  background: $color-fill-light;
}
.claim-sheet__amount-display > text {
  font-size: $font-caption;
  color: $color-text-3;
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
  font-size: $font-xl;
  font-variant-numeric: tabular-nums;
  color: $color-text-1;
}
.claim-sheet__amount-display .small-text {
  font-size: $font-xs;
  font-weight: $font-weight-normal;
  color: $color-text-3;
}
.claim-sheet__quick-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  font-size: $font-xs;
  color: $color-text-3;
}
.claim-sheet__edit-toggle {
  color: $color-primary;
  font-size: $font-xs;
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
  border-radius: $radius-panel;
  background: $color-primary-light;
  color: $color-primary;
  display: flex;
  align-items: center;
  justify-content: center;
  text-align: center;
  font-size: $font-caption;
}
.claim-sheet__quick-item.editing {
  background: $color-fill;
  border: 2rpx solid #dce5f8;
  box-sizing: border-box;
}
.claim-sheet__quick-item input {
  @include score-number;
  width: 100%;
  height: 100%;
  text-align: center;
  color: $color-primary;
  font-size: $font-caption;
}
.claim-sheet__note-row {
  display: flex;
  align-items: center;
  gap: $space-1-half;
  padding: 0 $space-2-half;
  border: 2rpx solid $color-border;
  border-radius: $radius-panel;
}
.claim-sheet__note {
  flex: 1;
  height: 76rpx;
  font-size: $font-caption;
  color: $color-text-1;
}
.claim-sheet__confirm {
  @include popup-submit;
}
.claim-sheet__confirm--disabled {
  @include popup-submit-disabled;
}
</style>
