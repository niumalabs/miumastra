<script setup lang="ts">
import { useId } from 'vue'
import type { CatalogEntry } from '../api/types'
import CoreIcon from '../workbench/core/CoreIcon.vue'
import UiButton from './UiButton.vue'

defineProps<{
  list: CatalogEntry & { completed: number; total: number; pending: number; ratio: number }
  disabled: boolean
}>()
defineEmits<{ edit: []; archive: [] }>()
const id = useId()
</script>

<template>
  <article class="catalog-card" :style="{ '--list-tint':list.color||'var(--accent)' }">
    <svg class="paper-edges" viewBox="0 0 152 86" aria-hidden="true" fill="none" stroke="currentColor">
      <path v-for="line in 9" :key="line" :transform="'translate(0 '+(line*5)+')'"
        d="M-5 14C48 20 47-27 98-13S126 7 161-12"/>
    </svg>
    <header>
      <svg class="notebook" aria-hidden="true" viewBox="0 0 36 36" fill="none">
        <defs>
          <linearGradient :id="id" x2=".8" y2="1">
            <stop stop-color="white" stop-opacity=".88"/>
            <stop offset=".43" stop-color="white" stop-opacity=".13"/>
            <stop offset="1" stop-color="#1c1048" stop-opacity=".22"/>
          </linearGradient>
        </defs>
        <rect x="6" y="4" width="25" height="30" rx="5" fill="currentColor" opacity=".65"/>
        <rect x="7" y="4" width="23" height="28" rx="4" fill="#fff" opacity=".84"/>
        <rect x="6" y="2" width="25" height="28" rx="5" fill="var(--list-tint)" stroke="currentColor"/>
        <rect x="6" y="2" width="25" height="28" rx="5" :fill="'url(#'+id+')'"/>
        <path d="M3 10h6m-6 6h6m-6 6h6" stroke="#212037" stroke-opacity=".65" stroke-width="3" stroke-linecap="round"/>
        <path d="M3 9h6m-6 6h6m-6 6h6" stroke="#eeeafa" stroke-width="2.3" stroke-linecap="round"/>
        <path d="M15 12h10m-10 5h7" stroke="var(--ink)" stroke-linecap="round" stroke-width="2.2" opacity=".66"/>
      </svg>
      <h2>{{ list.name }}</h2>
    </header>
    <div class="catalog-metrics">
      <div><span>待完成</span><strong>{{ list.pending }}</strong></div>
      <div><span>已完成</span><strong>{{ list.completed }}</strong></div>
      <div><span>全部</span><strong>{{ list.total }}</strong></div>
      <div class="ring" role="progressbar" :aria-label="list.name+'任务进度'" :aria-valuenow="list.ratio"
        :aria-valuetext="list.total?list.ratio+'%':'暂无任务'">
        <svg viewBox="0 0 56 56" aria-hidden="true" fill="none" stroke-width="4.5">
          <circle cx="28" cy="28" r="24" stroke="var(--line)"/>
          <circle v-if="list.ratio" cx="28" cy="28" r="24" stroke="currentColor" stroke-linecap="round"
            transform="rotate(-90 28 28)" pathLength="100" :stroke-dasharray="list.ratio+' 100'"/>
        </svg>
        <b>{{ list.total?list.ratio+'%':'—' }}</b>
      </div>
    </div>
    <footer class="list-footer">
      <RouterLink class="card-link" :to="{ name:'tasks',query:{list:list.id} }" :aria-label="'查看任务 · '+list.name">
        查看任务<CoreIcon name="right"/>
      </RouterLink>
      <UiButton :disabled="disabled" :aria-label="'编辑清单 · '+list.name" @click="$emit('edit')"><CoreIcon name="edit"/>编辑</UiButton>
      <UiButton :disabled="disabled" :aria-label="(list.archivedAt?'恢复使用':'归档')+' · '+list.name" @click="$emit('archive')">
        <CoreIcon :name="list.archivedAt?'restore':'archive'"/>{{ list.archivedAt?'恢复使用':'归档' }}
      </UiButton>
    </footer>
  </article>
</template>

<style scoped>
.catalog-card {
  --light-at: right top;
  --tone: color-mix(in srgb,var(--list-tint) 36%,white);
  gap: 16px;
  padding: 16px 17px 12px;
}
/* Keep the user's actual swatch on the notebook. Very dark choices need a lighter ring and link. */
@supports (color: oklch(from red l c h)) {
  .catalog-card { --tone: oklch(from var(--list-tint) max(.78,l) c h); }
}
.paper-edges {
  width: 45%;
  height: auto;
  max-width: 180px;
  position: absolute;
  top: 0;
  right: 0;
  z-index: -1;
  color: var(--tone);
  opacity: .22;
  border-radius: 0 var(--radius) 0 0;
  mask-image: linear-gradient(48deg,transparent 35%,#000 94%);
  pointer-events: none;
}
header,.list-footer { display: flex; align-items: center; }
header { gap: 10px; }
.notebook { color: var(--tone); flex: none; width: 32px; height: 32px; }
h2 { font-size: 16px; overflow-wrap: anywhere; }
.catalog-metrics {
  display: grid;
  grid-template-columns: repeat(3,minmax(0,1fr)) 54px;
  align-items: center;
  margin-top: auto;
  column-gap: 6px;
}
.catalog-metrics span { font-size: 12px; color: var(--muted); }
.catalog-metrics strong { display: block; margin-top: 3px; font-size: 22px; overflow-wrap: anywhere; }
.ring { display: grid; place-items: center; color: var(--tone); }
.ring > * { grid-area: 1/1; }
.ring svg { width: 54px; height: 54px; }
.ring b { font-size: 12px; }
.list-footer { gap: 5px; padding-top: 10px; border-top: 1px solid var(--line); flex-wrap: wrap; }
.list-footer .card-link {
  align-items: center;
  border: none;
  padding: 0;
  margin: 0 auto 0 0;
  min-height: 32px;
  gap: 4px;
  color: var(--tone);
  font-weight: 550;
}
.list-footer .ui-button {
  min-height: 32px;
  padding: 4px 7px;
  gap: 4px;
  font-size: 12px;
  color: var(--muted);
  border-color: transparent;
  background: transparent;
}
.list-footer .ui-button:is(:hover,:focus-visible):not(:disabled) { color: var(--text); background: var(--surface-raised); }
.list-footer svg { width: 14px; height: 14px; }
@media (pointer:coarse) {
  .list-footer .card-link,.list-footer .ui-button { min-height: 40px; }
}
</style>
