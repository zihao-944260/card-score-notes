<script setup lang="ts">
/**
 * ClaimSheet —— 记分录入面板（§8.2）
 * 选对象（已固定 by MemberRing tap）+ 金额输入 + 备注
 * from 恒=我（仅本人支出，§2.3）
 */
import { ref, computed, watch } from 'vue'
import { createClaim } from '@/api/card'
import BasePopup from '@/components/base/BasePopup/index.vue'
import BaseButton from '@/components/base/BaseButton/index.vue'
import { genClientToken } from '@/utils/clientToken'

const props = defineProps<{
  visible: boolean
  targetMember: { openId: string; nickName: string } | null
  roomId: string
  /** 预填金额（分）：打开时回填金额键盘，用于「记反向流水」等场景 */
  prefillAmountCent?: number
  /** 预填备注 */
  prefillNote?: string
}>()

const emit = defineEmits<{
  close: []
  success: [seq: number]
}>()

const amount = ref('')
const note = ref('')
const submitting = ref(false)

// P1 #4：打开时按 prefill 回填（记反向流水等场景）
watch(
  () => props.visible,
  (v) => {
    if (!v) return
    const yuan = (props.prefillAmountCent ?? 0) / 100
    amount.value = props.prefillAmountCent && props.prefillAmountCent > 0 ? String(yuan) : ''
    note.value = props.prefillNote || ''
  }
)

const amountCent = computed(() => {
  const n = parseInt(amount.value, 10)
  if (isNaN(n) || n <= 0) return 0
  return n * 100 // 输入的是"元"，转分
})

function onKeyTap(d: string): void {
  if (d === 'del') {
    amount.value = amount.value.slice(0, -1)
    return
  }
  if (amount.value.length < 6) {
    amount.value += d
  }
}

async function onSubmit(): Promise<void> {
  if (amountCent.value <= 0 || !props.targetMember || !props.roomId || submitting.value) return
  submitting.value = true
  try {
    const clientToken = genClientToken()
    const res = await createClaim(props.roomId, {
      toOpenId: props.targetMember.openId,
      amountCent: amountCent.value,
      note: note.value || undefined,
      clientToken
    })
    emit('success', res.seq)
    emit('close')
  } catch {
    // ApiError 已 toast
  } finally {
    submitting.value = false
  }
}

function clearAmount(): void {
  amount.value = ''
  note.value = ''
}
</script>

<template>
  <BasePopup :visible="props.visible" position="bottom" @close="emit('close')">
    <view class="claim-sheet">
      <text class="claim-sheet__title">向 {{ props.targetMember?.nickName || '' }} 支付</text>

      <!-- 金额键盘 -->
      <view class="claim-sheet__amount-row">
        <text class="claim-sheet__prefix">¥</text>
        <text class="claim-sheet__amount">{{ amount || '0' }}</text>
      </view>

      <!-- 数字键盘 -->
      <view class="claim-sheet__keys">
        <view v-for="k in ['1','2','3','4','5','6','7','8','9','.', '0', 'del']" :key="k"
          class="claim-sheet__key" @tap="onKeyTap(k)">
          <text :class="['claim-sheet__key-text', { 'claim-sheet__key-text--del': k === 'del' }]">
            {{ k === 'del' ? '⌫' : k }}
          </text>
        </view>
      </view>

      <!-- 备注 -->
      <input class="claim-sheet__note" v-model="note" placeholder="备注（选填，≤30字）" maxlength="30" />

      <!-- 操作 -->
      <view class="claim-sheet__actions">
        <BaseButton variant="secondary" @tap="clearAmount">
          <text class="claim-sheet__clear-text">清空</text>
        </BaseButton>
        <BaseButton :disabled="amountCent <= 0 || submitting" @tap="onSubmit">
          <text class="claim-sheet__submit-text">{{ submitting ? '提交中…' : '确认支付' }}</text>
        </BaseButton>
      </view>
    </view>
  </BasePopup>
</template>

<style lang="scss" scoped>
.claim-sheet {
  display: flex;
  flex-direction: column;
  gap: $space-3;
  padding: $space-4;
}

.claim-sheet__title {
  font-size: $font-md;
  font-weight: $font-weight-semibold;
  color: $color-text-1;
  text-align: center;
}

.claim-sheet__amount-row {
  display: flex;
  align-items: baseline;
  justify-content: center;
  gap: $space-2;
  padding: $space-3;
  background-color: $color-fill-light;
  border-radius: $radius-md;
}

.claim-sheet__prefix {
  font-size: $font-md;
  color: $color-text-3;
}

.claim-sheet__amount {
  font-size: 72rpx;
  font-weight: $font-weight-bold;
  color: $color-text-1;
}

.claim-sheet__keys {
  display: flex;
  flex-direction: row;
  flex-wrap: wrap;
  gap: $space-2;
  justify-content: center;
}

.claim-sheet__key {
  width: 96rpx;
  height: 96rpx;
  display: flex;
  align-items: center;
  justify-content: center;
  background-color: $color-fill;
  border-radius: $radius-md;
}

.claim-sheet__key-text {
  font-size: $font-lg;
  color: $color-text-1;
}

.claim-sheet__key-text--del {
  color: $color-danger;
}

.claim-sheet__note {
  padding: $space-2 $space-3;
  background-color: $color-fill-light;
  border-radius: $radius-sm;
  font-size: $font-sm;
  color: $color-text-1;
}

.claim-sheet__actions {
  display: flex;
  gap: $space-3;
}

.claim-sheet__actions :deep(.base-button) {
  flex: 1;
}

.claim-sheet__clear-text {
  font-size: $font-base;
}

.claim-sheet__submit-text {
  font-size: $font-base;
  color: #fff;
}
</style>
