<script setup lang="ts">
import CoreIcon from '../workbench/core/CoreIcon.vue'
const query=defineModel<string>({required:true})
defineProps<{label:string;count:number}>()
</script>
<template>
  <label class="collection-search">
    <CoreIcon name="search"/>
    <input v-model="query" type="search" :placeholder="label" :aria-label="label"/>
    <span role="status" v-if="query.trim()">{{count}} 项</span>
  </label>
</template>
<style scoped>
.collection-search{display:flex;align-items:center;gap:8px;min-width:0;width:min(100%,390px);padding:0 11px;border:1px solid var(--line);background:var(--surface);border-radius:9px;color:var(--muted);font-size:12px;white-space:nowrap}
.collection-search:focus-within{border-color:var(--focus);box-shadow:0 0 0 2px color-mix(in srgb,var(--accent) 20%,transparent)}
.collection-search svg{width:16px;height:16px;flex:none}
.collection-search input{flex:1;min-width:0;height:36px;min-height:0;border:0;background:none;padding:0;font-size:13px;color:var(--text);box-shadow:none;outline:none}
</style>
