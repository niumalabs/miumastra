<script setup lang="ts">
import { useConfirm } from '../components/use-confirm'
const confirmAction = useConfirm()
import {computed,onUnmounted,ref,watch} from 'vue'
import {notificationPlanApi,type NotificationPlanSettings} from '../api/notification-commands'
import {useSettingsForm} from '../composables/useSettingsForm'
import {useWorkspace} from '../stores/workspace'
import UiButton from './UiButton.vue'
import UiSchedulePicker from './UiSchedulePicker.vue'
import UiSelect from './UiSelect.vue'
import WorkspaceIcon from './WorkspaceIcon.vue'
defineProps<{reports:boolean}>()
const emit=defineEmits<{dirty:[boolean];connect:[];model:[]}>()
const orderError=computed(()=>!!draft.value&&draft.value.settings.first<draft.value.settings.second)
const store=useWorkspace()
const baseline=ref<NotificationPlanSettings|null>(null),draft=ref<NotificationPlanSettings|null>(null)
const {loading,feedback,failed,load,reset,persist,alive,notify}=useSettingsForm(notificationPlanApi.read,useResult,'通知设置暂不可读。')
const weekdays=['周日','周一','周二','周三','周四','周五','周六'].map((label,index)=>({label,value:String(index)}))
const dirty=computed(()=>!!baseline.value&&JSON.stringify(draft.value)!==JSON.stringify(baseline.value))
const local=computed(()=>draft.value?.reportDeliveryMode==='local')
const authorization=computed(()=>baseline.value?.reportAuthorization)
const push=computed(()=>baseline.value?.livePush)
const authReason=computed(()=>({WECHAT_UNCONFIGURED:'请先绑定微信',MODEL_UNCONFIGURED:'请在个人设置配置写作模型',SCHEDULE_DISABLED:'尚未启用日报或周报计划',SETTINGS_INVALID:'配置无法读取'} as Record<string,string>)[authorization.value?.reason??'']??'尚未授权')
const reminderPlan=computed(()=>{
  const settings=baseline.value?.settings
  if(!settings?.enabled)return '提醒总开关已关闭'
  const types=[settings.deadline&&'截止提醒',settings.brief&&!baseline.value?.briefSuppressed&&'每日任务简报'].filter(Boolean)
  return types.length?'发送到本人微信 · '+types.join('、'):'当前没有待发送的提醒计划'
})
const pushLabels={off:'未开启推送',waiting:'已授权，等待微信连接',live:'实时推送已开启',unavailable:'连接已变化，需要重新授权'}
watch(dirty,value=>emit('dirty',value),{flush:'sync'})
onUnmounted(()=>emit('dirty',false))
function useResult(next:NotificationPlanSettings){baseline.value=next;draft.value=JSON.parse(JSON.stringify(next))}
function cancel(){reset(baseline.value)}
async function save(){
  if(!draft.value||store.busy||!dirty.value||orderError.value)return
  const {settings,reports}=draft.value
  await persist(()=>notificationPlanApi.save(settings,reports),'通知计划已保存。','计划已保存。','未保存，请检查设置后重试。')
}
async function changeAuthorization(kind:'push'|'report',enable:boolean){
  if(!local.value||dirty.value||store.busy||loading.value)return
  const signature=authorization.value?.signature
  const prompt=kind==='push'?(enable?'确认向当前绑定的本人微信自动发送任务提醒和每日简报？':'确认关闭微信定时推送？'):
    enable?'确认按已保存的时间和模板，将报告工作素材交给所列模型润色，再将报告发送到本人微信？':'确认撤销自动报告发送授权？'
  if(!await confirmAction(prompt)||!alive())return
  const ok=await store.write(async()=>{
    if(kind==='push')await notificationPlanApi.push(enable,true)
    else await notificationPlanApi.authorize(enable?'authorize':'revoke',true,signature)
  },'发送授权已更新。')
  if(!alive())return
  if(ok){await load();if(alive()&&!failed.value)feedback.value='发送授权已更新。'}
  else notify(store.notice||'发送授权未更新。',true)
}
</script>
<template>
  <div class="notice-settings">
    <p v-if="loading" role="status">正在读取计划…</p>
    <template v-if="draft">
      <h2 class="settings-title"><WorkspaceIcon :name="reports?'report':'bell'"/>{{ reports?'自动报告':'任务提醒' }}
        <small class="zone"><WorkspaceIcon name="clock"/>北京时间</small>
      </h2>
      <form id="notice-plan" class="notice-form" @submit.prevent="save">
        <p v-if="!local" class="plan-note">{{draft.mode==='simulation'?'当前仅模拟运行，不会实际发送。':'当前仅保存计划，不会自动发送。'}}</p>
        <section v-if="!reports" class="notice-card">
          <header>
            <h3><WorkspaceIcon name="clock"/>提醒计划</h3>
            <label class="notice-toggle">提醒总开关<input v-model="draft.settings.enabled" type="checkbox" :disabled="store.busy"></label>
          </header>
          <p v-if="!draft.settings.enabled" class="muted">已暂停截止提醒和每日简报，时间设置会保留。</p>
          <div class="plan-row">
            <label class="notice-toggle"><span>任务截止提醒<small>按每项任务的截止时间倒推</small></span><input v-model="draft.settings.deadline" type="checkbox" :disabled="store.busy"></label>
            <div class="times">
              <label v-for="(key,i) in (['first','second'] as const)" :key="key" class="lead">
                {{ i?'再次':'首次' }}提前
                <input type="number" min="1" max="168" step="1" v-model.number="draft.settings[key]" required :aria-invalid="orderError" :disabled="store.busy">小时
              </label>
            </div>
          </div>
          <p v-if="orderError" role="alert">首次提醒的提前小时数应大于或等于第二次。</p>
          <div class="plan-row">
            <label class="notice-toggle"><span>每日任务简报<small>汇总任务清单，工作日报在「自动报告」设置</small></span><input v-model="draft.settings.brief" type="checkbox" :disabled="store.busy"></label>
            <div class="times">每天<UiSchedulePicker kind="time" label="简报时间" v-model="draft.settings.clock" :clearable="false" :disabled="store.busy"/></div>
          </div>
        </section>
        <section v-else class="notice-card reports">
          <header><h3><WorkspaceIcon name="calendar"/>生成计划</h3><small>{{ draft.reports.daily||draft.reports.weekly?'已选 '+(Number(draft.reports.daily)+Number(draft.reports.weekly))+' 项':'未开启' }}</small></header>
          <div v-for="key in (['daily','weekly'] as const)" :key="key" class="plan-row">
            <label class="notice-toggle">自动{{ key==='daily'?'日报':'周报' }}<input v-model="draft.reports[key]" type="checkbox" :disabled="store.busy"></label>
            <div v-if="key==='daily'" class="times">每天<UiSchedulePicker kind="time" label="日报时间" v-model="draft.reports.dailyClock" :clearable="false" :disabled="store.busy"/></div>
            <div v-else class="times"><UiSelect label="每周" :model-value="String(draft.reports.weeklyDay)" :options="weekdays" @update:model-value="draft.reports.weeklyDay=Number($event)" :disabled="store.busy"/><UiSchedulePicker kind="time" label="周报时间" v-model="draft.reports.weeklyClock" :clearable="false" :disabled="store.busy"/></div>
            <details class="template">
              <summary>编辑{{ key==='daily'?'日报':'周报' }}模板</summary>
              <textarea v-model="draft.reports[key==='daily'?'dailyTemplate':'weeklyTemplate']" :aria-label="key==='daily'?'日报模板':'周报模板'" rows="7" maxlength="4000" :disabled="store.busy"/>
            </details>
          </div>
        </section>
        <p v-if="!reports&&draft.briefSuppressed&&!dirty" class="muted">已授权的同一时段日报将代替每日任务简报。</p>
        <Teleport v-if="dirty" to="#settings-actions" defer>
          <UiButton :disabled="store.busy" @click="cancel">取消修改</UiButton>
          <UiButton variant="primary" form="notice-plan" type="submit" :disabled="orderError||store.busy">保存计划</UiButton>
        </Teleport>
      </form>
      <p v-if="local&&dirty" class="plan-note">请先保存或取消修改，再调整发送授权。</p>
      <section v-if="!reports&&local&&push" class="notice-card delivery">
        <div class="delivery-info">
          <h3><WorkspaceIcon name="chat"/>微信提醒推送 <small :class="{ready:push.state==='live'}">{{pushLabels[push.state]}}</small></h3>
          <p v-if="push.bound" class="muted">{{reminderPlan}}</p>
          <p v-else class="muted">请先绑定本人微信。</p>
        </div>
        <div class="form-footer">
          <UiButton v-if="!push.bound" :disabled="dirty||store.busy||loading" @click="emit('connect')">去消息接入</UiButton>
          <UiButton v-if="push.enabled" :disabled="dirty||store.busy||loading" @click="changeAuthorization('push',false)">关闭推送</UiButton>
          <UiButton v-if="push.bound&&(!push.enabled||push.state==='unavailable')" :disabled="dirty||store.busy||loading" @click="changeAuthorization('push',true)">授权推送</UiButton></div>
      </section>
      <section v-if="reports&&local&&authorization" class="notice-card delivery delivery-reports">
        <div class="delivery-info">
          <h3><WorkspaceIcon name="send"/>自动报告发送 <small :class="{ready:authorization.enabled&&authorization.connected}">{{ authorization.enabled?(authorization.connected?'已授权，连接就绪':'已授权，等待连接'):authorization.ready?'待本人授权':authReason }}</small></h3>
          <p class="muted">按已保存的计划，将工作素材交给写作模型，生成报告后发送到本人微信。</p>
          <div v-for="report in authorization.reports??[]" :key="report.kind" class="authorization-report">
            <strong>{{ report.kind==='daily'?'日报 · 每天':'周报 · '+weekdays.find(v=>Number(v.value)===report.weekday)?.label }} {{report.time}}</strong>
            <small>{{report.destination}} · {{report.host}}</small>
          </div>
          <p v-if="draft.briefSuppressed" class="muted">已授权的同一时段日报将代替每日任务简报。</p>
        </div>
        <div class="form-footer">
          <UiButton v-if="authorization.reason==='WECHAT_UNCONFIGURED'" :disabled="dirty||store.busy" @click="emit('connect')">去绑定微信</UiButton>
          <UiButton v-if="authorization.reason==='MODEL_UNCONFIGURED'" :disabled="dirty||store.busy" @click="emit('model')">分配写作模型</UiButton>
          <UiButton v-if="authorization.enabled" :disabled="dirty||store.busy||loading" @click="changeAuthorization('report',false)">撤销自动发送</UiButton>
          <UiButton v-else-if="authorization.ready" :disabled="dirty||store.busy||loading||!authorization.signature" @click="changeAuthorization('report',true)">确认并授权发送</UiButton></div>
      </section>
    </template>
    <UiButton v-else-if="!loading" @click="load">重新读取</UiButton>
    <p v-if="feedback" :role="failed?'alert':'status'" class="muted">{{ feedback }}</p>
  </div>
</template>
<style scoped>
.notice-settings,.notice-form,.notice-card{display:grid;gap:12px;min-width:0;grid-template-columns:minmax(0,1fr)}
.notice-card{--tone:var(--amber);border:1px solid var(--line);border-radius:13px;padding:16px 18px;background:var(--setting-surface)}
.reports{--tone:var(--aqua)}
.notice-form .notice-card{gap:0;padding:0 16px}
.notice-card header,.notice-toggle,.plan-note,h3,.times,.lead{display:flex;align-items:center;gap:8px}
.notice-card header{justify-content:space-between;flex-wrap:wrap;margin:0 -16px;padding:11px 16px;background:linear-gradient(105deg,color-mix(in srgb,var(--tone) 11%,transparent),transparent);border-radius:12px 12px 0 0}
.notice-card header h3{color:var(--tone)}
.plan-note,header small,header .notice-toggle,.times{color:var(--muted);font-size:12px}
.plan-note svg,h3 svg{width:16px;height:16px;flex:none}
.plan-row{display:grid;align-items:center;grid-template-columns:minmax(0,1fr) auto;gap:5px 12px;padding:15px 0;border-top:1px solid var(--line)}
.notice-toggle{cursor:pointer;justify-content:space-between}
.plan-row .notice-toggle{flex-direction:row-reverse;justify-content:flex-end;gap:12px}
.times{gap:12px;flex-wrap:wrap;justify-content:end}
.times :deep(.ui-field){width:112px}
.times :deep(.ui-field>span:first-child){position:absolute;clip-path:inset(50%);width:1px;height:1px;overflow:hidden}
.times :deep(button),.lead input{min-height:34px;height:34px;font-size:13px}
.lead{gap:6px}
.lead input{width:66px;padding:5px 7px}
.notice-settings .zone{display:flex;margin-left:auto;align-items:center;gap:6px;font-weight:450;color:var(--muted);white-space:nowrap}
.zone svg{width:14px;height:14px}
.notice-toggle span small{display:block;margin-top:3px;color:var(--muted);font-weight:400}
.notice-card header+p,.notice-card [role=alert]{padding:10px 0}
.notice-card [role=alert]{color:var(--red)}
.reports .plan-row{row-gap:0}
.template{grid-column:1/-1;min-width:0}
.template summary{cursor:pointer;color:var(--accent);font-size:12px;width:fit-content;margin-left:48px;padding:4px 0}
.template summary:hover{color:var(--text)}
.template textarea{display:block;width:100%;margin-top:9px;line-height:1.7;resize:vertical}
.delivery{display:flex;align-items:center;justify-content:space-between;gap:14px}
.delivery-info{display:grid;min-width:0;gap:7px;overflow-wrap:anywhere}
.delivery h3{flex-wrap:wrap}
.delivery h3 svg{color:var(--green)}
.delivery-reports h3 svg{color:var(--aqua)}
.delivery small{color:var(--muted);font-weight:450}
.delivery h3 small{color:var(--amber)}
.delivery h3 small.ready{color:var(--green)}
.delivery .form-footer{display:flex;flex-wrap:wrap;gap:7px;flex-shrink:0;margin:0;max-width:32%;justify-content:flex-end}
.authorization-report{display:flex;align-items:baseline;gap:4px 12px;flex-wrap:wrap;font-size:12px;font-variant-numeric:tabular-nums}
@container settings (max-width:650px){
  .plan-row{grid-template-columns:minmax(0,1fr);gap:9px}
  .plan-row .notice-toggle{flex-direction:row;justify-content:space-between}
  .times{justify-content:start;gap:6px}
  .times :deep(.ui-field){width:min(110px,48%)}
  .template summary{margin:6px 0 0}
  .reports .times{margin-top:9px}
  .notice-form .notice-card,.delivery{padding-inline:12px}
  .notice-card header{margin-inline:-12px;padding-inline:12px}
  .delivery{flex-direction:column;align-items:stretch;gap:10px}
  .delivery .form-footer{max-width:none}
}
</style>
