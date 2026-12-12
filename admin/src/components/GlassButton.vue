<script setup lang="ts">
import { useGlassControl } from './liquid-glass/use-glass-control'
defineOptions({ inheritAttrs: false })
const element = useGlassControl('button')
</script>

<template>
  <el-button ref="element" class="glass-control glass-button" v-bind="$attrs"><slot /></el-button>
</template>
