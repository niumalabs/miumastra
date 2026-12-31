<script setup lang="ts">
import { iconPaths as paths } from './icon-paths'
withDefaults(defineProps<{name:string; weight?:string}>(),{weight:'1.65'})
</script>
<template>
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" :stroke-width="weight" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" v-html="Object.hasOwn(paths,name)?paths[name]:''" />
</template>
