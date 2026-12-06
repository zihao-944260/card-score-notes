<script setup lang="ts">
/**
 * 本地 SVG 图标封装。
 * 使用 image 加载静态 SVG，兼容小程序端；颜色通过图标资源本身区分。
 */
type IconName =
  | 'back'
  | 'arrow-right'
  | 'chevron-right'
  | 'plus'
  | 'room'
  | 'scan'
  | 'qrcode'
  | 'copy'
  | 'check'
  | 'settings'
  | 'feedback'
  | 'info'
  | 'spade'

type IconTone = 'default' | 'white' | 'muted' | 'primary' | 'green' | 'gray'

const props = withDefaults(defineProps<{ name: IconName; tone?: IconTone }>(), {
  tone: 'default',
})

const fileMap: Record<IconName, string> = {
  back: 'back',
  'arrow-right': 'arrow-right',
  'chevron-right': 'chevron-right',
  plus: 'plus',
  room: 'room',
  scan: 'scan',
  qrcode: 'qrcode',
  copy: 'copy',
  check: 'check',
  settings: 'settings',
  feedback: 'feedback',
  info: 'info',
  spade: 'spade',
}

const src = `/static/icons/${fileMap[props.name]}-${props.tone}.svg`
</script>

<template>
  <image class="base-icon" :src="src" mode="aspectFit" />
</template>

<style lang="scss" scoped>
.base-icon {
  width: 1em;
  height: 1em;
  display: block;
  flex: none;
}
</style>
