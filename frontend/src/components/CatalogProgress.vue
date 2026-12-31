<script setup lang="ts">
defineProps<{item:{name:string;total:number;pending:number;completed:number;ratio:number;late?:number}}>()
</script>

<template>
  <div class="catalog-metrics">
    <template v-if="item.total">
      <div class="counts">
        <span v-if="item.pending">待完成 <b>{{ item.pending }}</b></span>
        <span v-if="item.late" class="late">逾期 {{ item.late }}</span>
        <span class="completed">已完成 {{ item.completed }} / {{ item.total }}</span>
      </div>
      <div class="track" role="progressbar" :aria-label="item.name+'任务进度'" :aria-valuenow="item.ratio" :title="item.ratio+'%'">
        <span :style="{width:item.ratio+'%'}"></span>
      </div>
    </template>
    <span v-else>暂无任务</span>
  </div>
</template>

<style scoped>
.catalog-metrics{margin-top:auto;min-width:0;color:var(--muted);font-size:12px;line-height:1.6}
.counts{display:flex;gap:2px 12px;flex-wrap:wrap;align-items:baseline}
.counts b{font-size:14px;color:var(--text)}
.late{color:var(--red)}
.completed:not(:first-child){margin-left:auto}
.track{margin-top:7px;height:4px;border-radius:4px;background:var(--line)}
.track span{display:block;height:100%;border-radius:inherit;background:var(--tone)}
</style>
