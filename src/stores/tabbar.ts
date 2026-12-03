import { defineStore } from 'pinia'
import { computed, ref } from 'vue'
import { tabIndexOf, type TabBarKey } from '@/constants/tabbar'

export const useTabBarStore = defineStore('tabbar', () => {
  const active = ref<TabBarKey>('home')
  const prev = ref<TabBarKey>('home')
  const switchSeq = ref(0)

  const activeIndex = computed(() => tabIndexOf(active.value))
  const prevIndex = computed(() => tabIndexOf(prev.value))

  function go(key: TabBarKey): void {
    if (key === active.value) return
    prev.value = active.value
    active.value = key
    switchSeq.value += 1
  }

  return { active, prev, activeIndex, prevIndex, switchSeq, go }
})
