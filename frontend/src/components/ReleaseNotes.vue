<script setup lang="ts">
defineProps<{items:string[];installed?:boolean}>()
</script>
<template>
  <div class="release-notes">
    <details v-if="installed">
      <summary>查看当前版本更新说明</summary>
      <ul><li v-for="item in items" :key="item">{{item}}</li></ul>
    </details>
    <template v-else>
      <h3>本次更新</h3>
      <ul><li v-for="item in items" :key="item">{{item}}</li></ul>
    </template>
  </div>
</template>
<style scoped>
.release-notes{flex:1 0 100%;min-width:0;border-top:1px solid var(--line);padding-top:12px;font-size:13px;line-height:1.65}
h3,summary{font-size:13px;font-weight:600;margin:0}
summary{width:fit-content;color:var(--accent);cursor:pointer;border-radius:4px}
summary:hover{text-decoration:underline}
summary:focus-visible{outline:2px solid var(--focus);outline-offset:3px}
ul{margin:6px 0 0;padding-inline-start:1.25em;overflow-wrap:anywhere;color:var(--text)}
li::marker{color:var(--accent)}
li+li{margin-top:5px}
</style>
