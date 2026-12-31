<script setup lang="ts">
import type {resultLines} from './result-text'
defineProps<{lines:ReturnType<typeof resultLines>}>()
</script>
<template>
  <div class="result-copy">
    <template v-for="(line,i) in lines" :key="i">
      <div v-if="'rows' in line" class="result-table" tabindex="0">
        <table>
          <thead><tr><th v-for="(value,k) in line.rows[0]" :key="k" scope="col">{{value}}</th></tr></thead>
          <tbody><tr v-for="(row,j) in line.rows.slice(1)" :key="j"><td v-for="(value,k) in row" :key="k">{{value}}</td></tr></tbody>
        </table>
      </div>
      <div v-else :class="line.kind"><component v-for="(part,j) in line.parts" :key="j" :is="part.tag">{{part.value}}</component></div>
    </template>
  </div>
</template>
<style scoped>
.result-copy{white-space:pre-wrap;overflow-wrap:anywhere;user-select:text}
.result-table{overflow-x:auto;margin:10px 0}
table{border-collapse:collapse;width:100%;font-size:.95em}
th,td{text-align:left;min-width:5em;vertical-align:top;padding:5px 9px;border:1px solid var(--line)}
th{background:var(--active)}
.result-copy .heading{font-size:1.1em;font-weight:700;margin:12px 0 4px}
.result-copy .heading:first-child{margin-top:0}
.result-copy .line:empty,.result-copy .line:has(>span:only-child:empty){height:.6em}
.result-copy .bullet{padding-left:16px;position:relative}
.bullet::before{content:"•";position:absolute;left:1px;color:var(--accent)}
.quote{border-left:2px solid var(--accent);padding-left:10px;color:var(--muted)}
.code,code{font-family:ui-monospace,monospace;background:var(--active);padding:1px 5px}
</style>
