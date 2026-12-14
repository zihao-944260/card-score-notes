import { ref, computed, onBeforeUnmount } from 'vue'

export function useJoinModal() {
  const codeInput = ref('')
  const joinVisible = ref(false)
  const joinInputFocused = ref(false)
  const keyboardHeight = ref(0)
  const joinOverlayStyle = computed(() => ({
    bottom: `${Math.max(0, keyboardHeight.value - 8)}px`,
  }))

  function closeJoinModal(): void {
    joinVisible.value = false
    joinInputFocused.value = false
    keyboardHeight.value = 0
    uni.hideKeyboard()
    codeInput.value = ''
  }

  function onKeyboardHeightChange(result: { height: number }): void {
    keyboardHeight.value = joinVisible.value ? result.height : 0
  }

  uni.onKeyboardHeightChange(onKeyboardHeightChange)
  onBeforeUnmount(() => {
    uni.offKeyboardHeightChange(onKeyboardHeightChange)
  })

  function openJoinModal(): void {
    codeInput.value = ''
    joinInputFocused.value = false
    joinVisible.value = true
    setTimeout(() => {
      if (joinVisible.value) joinInputFocused.value = true
    }, 80)
  }

  return {
    codeInput,
    joinVisible,
    joinInputFocused,
    joinOverlayStyle,
    openJoinModal,
    closeJoinModal,
  }
}
