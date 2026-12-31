<script setup lang="ts">
import {computed,ref} from 'vue'
import type {Task} from '../api/types'
import {matchesTaskQuery} from '../composables/task-views'
import PagedRows from './PagedRows.vue'
import CollectionSearch from './CollectionSearch.vue'
const props=defineProps<{rows:Task[];flat?:boolean}>()
const query=ref(''),showDone=ref(false)
const matches=computed(()=>props.rows.filter(t=>matchesTaskQuery(t,query.value)))
const primary=computed(()=>props.flat?matches.value:matches.value.filter(t=>t.status!=='done'))
const done=computed(()=>props.flat?[]:matches.value.filter(t=>t.status==='done'))
</script>
<template>
  <PagedRows :rows="primary" :reset="query">
    <template v-if="rows.length>10||query" #tools>
      <CollectionSearch v-model="query" label="搜索当天任务或编号" :count="matches.length"/>
    </template>
    <template #default="{items}"><slot :items="items"/></template>
  </PagedRows>
  <p v-if="query&&!matches.length" role="status" class="muted">当天没有匹配的任务。</p>
  <template v-if="done.length">
    <button type="button" class="finished" :aria-expanded="showDone" @click="showDone=!showDone" v-if="primary.length&&!query">
      <span aria-hidden="true">{{showDone?'▾':'▸'}}</span> 已完成 · {{done.length}}
    </button>
    <PagedRows v-if="showDone||!!query||!primary.length" :rows="done" :reset="query" v-slot="{items}"><slot :items="items"/></PagedRows>
  </template>
</template>
<style scoped>
.finished{width:100%;display:flex;align-items:center;gap:7px;cursor:pointer;text-align:left;border:0;background:none;color:var(--muted);font-size:13px;padding:12px 0}
.finished:hover,.finished:focus-visible{color:var(--focus);background:var(--active)}
.finished span{color:var(--accent)}
</style>
