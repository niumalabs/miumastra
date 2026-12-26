<script setup lang="ts">
import { computed } from 'vue'
import UiButton from './UiButton.vue'
import WorkspaceIcon from './WorkspaceIcon.vue'

const props=defineProps<{period:'day'|'week'|'month'}>()
defineEmits<{move:[offset:-1|1];reset:[]}>()
const labels=computed(()=>({
  day:['上一天','今天','下一天'],
  week:['上周','本周','下周'],
  month:['上个月','今天','下个月'],
})[props.period])
</script>

<template>
  <div class="period-navigation" role="group" :aria-label="period==='week'?'切换周次':period==='day'?'切换日期':'切换月份'">
    <UiButton :aria-label="labels[0]" :title="labels[0]" @click="$emit('move',-1)"><WorkspaceIcon name="left"/></UiButton>
    <UiButton @click="$emit('reset')">{{ labels[1] }}</UiButton>
    <UiButton :aria-label="labels[2]" :title="labels[2]" @click="$emit('move',1)"><WorkspaceIcon name="right"/></UiButton>
  </div>
</template>

<style scoped>
.period-navigation{display:inline-flex;align-items:center;gap:2px;padding:3px;border-radius:9px;background:var(--surface-raised)}
.period-navigation .ui-button{border-color:transparent;background:transparent;min-height:32px;padding:0 9px}
.period-navigation .ui-button:not(:nth-child(2)){width:34px;padding:0}
.period-navigation .ui-button:hover:not(:disabled){background:var(--control-selected)}
.period-navigation svg{width:16px;height:16px}
</style>
