<script setup lang="ts">
import UiButton from './UiButton.vue'
const props=defineProps<{page:number;pages:number;total:number;disabled?:boolean;jump?:boolean}>()
const emit=defineEmits<{change:[number]}>()
function go(event:Event){
  const field=(event.currentTarget as HTMLFormElement).elements.namedItem('page') as HTMLInputElement
  const page=field.valueAsNumber
  if(!props.disabled&&Number.isInteger(page)&&page>=1&&page<=props.pages&&page!==props.page)emit('change',page)
}
</script>
<template>
  <div v-if="pages>1" class="pagination-bar">
    <form v-if="jump&&pages>4" @submit.prevent="go" class="jump-page">
      <input :key="page" type="number" name="page" aria-label="跳转到第几页" min="1" :max="pages" :value="page" required :disabled="disabled"/>
      <span class="muted">/ {{pages}} 页</span>
      <UiButton type="submit" :disabled="disabled">跳转</UiButton>
    </form>
    <span v-else class="muted">共 {{ total }} 条 · {{ page }}/{{ pages }} 页</span>
    <div><UiButton :disabled="disabled||page<=1" @click="emit('change',page-1)">上一页</UiButton><UiButton :disabled="disabled||page>=pages" @click="emit('change',page+1)">下一页</UiButton></div>
  </div>
</template>
<style scoped>
.jump-page{display:flex;align-items:center;gap:6px;font-size:12px;font-variant-numeric:tabular-nums}
.jump-page input{width:58px;min-height:28px;height:28px;padding:3px 5px;font-size:12px}
</style>
