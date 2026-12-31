<script setup lang="ts">
import {computed,nextTick,ref,watch} from 'vue'
import {notificationPlanApi,type NotificationPlanSettings} from '../../api/notification-commands'
import {field,type DeliveryReceipt} from '../../api/fieldwork'
import {shiftDay,shortDay} from '../../composables/dates'
import {useWorkspace} from '../../stores/workspace'
import ReportRequirements from './ReportRequirements.vue'
import WorkspaceIcon from '../WorkspaceIcon.vue'
const props=defineProps<{period:string;date:string;locked:boolean;draft:boolean}>()
const emit=defineEmits<{daily:[date:string]}>()
const store=useWorkspace()
const today=computed(()=>store.minute.slice(0,10))
const plan=ref<NotificationPlanSettings>()
const receipts=ref<Record<'daily'|'brief',DeliveryReceipt|null>>()
const failed=ref(false),updates=ref(0)
const editor=ref<{period:'day'|'week';template:string;revision:number;authorized:boolean}>()
watch([()=>store.minute,()=>store.generation,updates],async(_,__,cleanup)=>{
  let active=true
  cleanup(()=>{active=false})
  const [settings,latest]=await Promise.allSettled([notificationPlanApi.read(),field<NonNullable<typeof receipts.value>>('reportReceipt')])
  if(!active)return
  plan.value=settings.status==='fulfilled'?settings.value:undefined
  receipts.value=latest.status==='fulfilled'?latest.value:undefined
  failed.value=!plan.value||!receipts.value
},{immediate:true})
const status=computed(()=>{
  const data=plan.value
  if(!data)return ''
  if(!data.reports.daily)return '自动日报未开启'
  const auth=data.reportAuthorization
  const state=data.reportDeliveryMode!=='local'?'仅预览':!auth?.enabled?'未授权发送':auth.connected?'已授权':'等待微信连接'
  return '自动日报 '+data.reports.dailyClock+' · '+state
})
const receiptLabels={sent:'微信已受理',queued:'待发送',unknown:'送达未确认',failed:'发送失败',cancelled:'已取消'}
const recent=computed(()=>[
  {label:'日报',item:receipts.value?.daily},{label:'任务简报',item:receipts.value?.brief}
].flatMap(({label,item})=>item?[{label,item}]:[]))
function open(){
  if(!plan.value||props.locked)return
  const daily=props.period==='day',reports=plan.value.reports
  editor.value={period:daily?'day':'week',template:daily?reports.dailyTemplate:reports.weeklyTemplate,revision:reports.revision,authorized:!!plan.value.reportAuthorization?.enabled}
}
defineExpose({open,ready:computed(()=>!!plan.value&&props.draft)})
function saved(){
  editor.value=undefined
  plan.value=undefined
  updates.value++
  void nextTick(()=>store.requestRefresh())
}
</script>
<template>
  <div class="daily-bar">
    <div class="daily-tools">
      <div class="quick" role="group" aria-label="快速查看日报">
        <button v-for="(name,n) in ['今日日报','昨日日报']" :key="name" type="button" :disabled="locked"
          :aria-pressed="period==='day'&&date===shiftDay(today,-n)" @click="emit('daily',shiftDay(today,-n))">{{name}}</button>
      </div>
    </div>
    <div class="schedule">
      <RouterLink :to="{name:'settings',query:{section:'reports'}}"><WorkspaceIcon name="clock"/>{{status||'自动报告设置'}} ›</RouterLink>
      <template v-if="plan?.reportDeliveryMode==='local'">
        <RouterLink v-for="{label,item} in recent" :key="label" :to="item.rejected?{name:'settings',query:{section:'connections'}}:{name:'operations'}" :class="{warning:item.state==='failed'||item.state==='unknown'}">
          {{shortDay(item.date,today)}} {{label}} · {{item.rejected?'微信拒收或会话已过期':receiptLabels[item.state]}} ›
        </RouterLink>
      </template>
      <button v-if="failed" type="button" @click="updates++">状态读取失败，重试</button>
    </div>
    <ReportRequirements v-if="editor" :label="editor.period==='day'?'日报':'周报'" :source="editor" @close="editor=undefined" @saved="saved"/>
  </div>
</template>
<style scoped>
.daily-bar,.daily-tools,.schedule,.quick,.schedule a{display:flex;align-items:center}
.daily-bar{grid-column:1/-1;gap:8px 16px;flex-wrap:wrap;justify-content:space-between;border-top:1px solid var(--line);padding-top:12px;font-size:12px}
.daily-tools,.schedule{flex-wrap:wrap;gap:7px 12px}
.daily-tools .ui-button{min-height:32px;font-size:12px;padding:5px 10px}
.quick{border-radius:9px;background:var(--panel);border:1px solid var(--line);padding:2px;gap:2px}
.quick button,.schedule button{border:0;border-radius:6px;cursor:pointer;padding:6px 10px;color:var(--muted);background:transparent;font:inherit;font-weight:600}
.quick button[aria-pressed=true],.quick button:not(:disabled):hover{color:var(--accent);background:color-mix(in srgb,var(--accent) 15%,transparent)}
.quick button:disabled{opacity:.6;cursor:default}
.schedule a{gap:5px;line-height:1.65;color:var(--muted);text-decoration:none;min-height:26px}
.schedule svg{height:15px;width:15px}
.schedule a.warning{color:var(--amber)}
.schedule a:is(:focus-visible,:hover),.schedule button:hover{color:var(--accent);text-decoration:underline;text-underline-offset:4px}
</style>
