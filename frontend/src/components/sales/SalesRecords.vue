<script setup lang="ts">
import {computed,ref,watch,nextTick} from 'vue'
import {salesApi,type SalesItem,type SalesKind,type HistoryLine} from '../../api/sales'
import {labels,fields,recordFields,display,actions,canEdit,available,copy,errorText,timeLabel} from './model'
import UiSelect from '../UiSelect.vue'
import UiButton from '../UiButton.vue'
import EmptyState from '../EmptyState.vue'
import {useConfirm} from '../use-confirm'
const props=defineProps<{items:SalesItem[];kinds:SalesKind[];target?:string;projectId:string}>()
const emit=defineEmits<{create:[k:SalesKind];edit:[r:SalesItem];act:[r:SalesItem,a:string];doc:[];choose:[r:SalesItem];derive:[r:SalesItem,k:'promise'|'assignment']}>()
const confirm=useConfirm()
const kind=ref<SalesKind>(props.kinds[0]),selected=ref(''),q=ref(''),filter=ref('all'),history=ref<HistoryLine[]>()
const detail=ref<HTMLElement>(),error=ref(''),copied=ref(''),busy=ref(false)
const active=(k:SalesKind)=>props.items.filter(r=>r.kind===k&&!r.archived)
const label=(k:SalesKind)=>k==='promise'?'双方承诺':k==='assignment'?'协作单':labels[k]
const summary=(r:SalesItem)=>{
  const d=r.data
  if(r.kind==='log'&&r.data.visibility==='personal')return '个人备忘 · '+d.when
  if(r.kind==='log')return display(fields.log[0],d.topic)+' · '+d.when
  if(r.kind==='promise')return (d.party==='ours'?'我方':'客户方')+' · '+d.owner+' · '+d.due
  if(r.kind==='bid')return display(fields.bid[0],d.level)+' · '+d.origin
  if(r.kind==='assignment')return (d.target==='agent'?[d.role,d.channel||d.owner].filter(Boolean).join(' · '):d.owner)+' · '+d.due
  if(r.kind==='retro')return display(fields.retro[0],d.outcome)+' · '+d.when
  if(r.kind==='poc')return [d.version,d.owner,d.due].filter(Boolean).join(' · ')||d.metric
  return timeLabel(r.updatedAt)
}
const filters=computed(()=>[
  {value:'all',label:'全部记录'},
  ...(['promise','assignment','poc'].includes(kind.value)?[{value:'open',label:'未办结'},{value:'attention',label:'待跟进'}]:[]),
  ...(kind.value==='bid'?[{value:'mandatory',label:'重点条款'},{value:'issue',label:'需核对证明'},{value:'risk',label:'风险与偏离'}]:[]),
  {value:'archived',label:'已归档'}
])
const matches=computed(()=>props.items.filter(r=>{
  if(r.kind!==kind.value||r.archived!==(filter.value==='archived'))return false
  if(filter.value==='open'&&['confirmed','cancelled','approved','declined','passed'].includes(r.phase))return false
  if(filter.value==='attention'&&!r.attention)return false
  if(filter.value==='mandatory'&&r.data.level!=='mandatory')return false
  if(filter.value==='issue'&&!r.issues?.some(i=>i.includes('证明')))return false
  if(filter.value==='risk'&&!r.data.risk&&!['negative','uncertain'].includes(r.data.deviation))return false
  return [r.title,r.code,r.label,...Object.values(r.data),r.delivery||'',r.review||''].join(' ').toLowerCase().includes(q.value.toLowerCase())
}))
const current=computed(()=>matches.value.find(r=>r.id===selected.value)||matches.value[0])
const mainActions=computed(()=>current.value?available(current.value).filter(a=>a!=='archive'&&a!=='cancel'):[])
const archivedProfile=computed(()=>kind.value==='profile'&&props.items.some(r=>r.kind==='profile'))
function selectKind(k:SalesKind){kind.value=k;q.value='';filter.value='all';selected.value=''}
function choose(r:SalesItem){
  selected.value=r.id
  emit('choose',r)
  if(window.innerWidth<940)void nextTick(()=>detail.value?.scrollIntoView({block:'nearest'}))
}
const targetItem=computed(()=>props.items.find(r=>r.id===props.target))
watch(()=>targetItem.value?.version,()=>{
  const item=targetItem.value
  if(!item||!props.kinds.includes(item.kind))return
  if(item.id===selected.value&&item.kind===kind.value&&matches.value.some(r=>r.id===item.id))return
  selectKind(item.kind);if(item.archived)filter.value='archived'
  selected.value=item.id
},{immediate:true})
watch(()=>current.value?.version,()=>{history.value=undefined;error.value='';copied.value=''})
async function timeline(item:SalesItem){
  if(history.value){history.value=undefined;return}
  busy.value=true;error.value=''
  try{
    const res=await salesApi.history(item.id)
    if(item.version===current.value?.version)history.value=res.items
  }catch(e){error.value=errorText(e)}
  finally{busy.value=false}
}
async function reusable(item:SalesItem){
  if(!await confirm('只复制「可复用的脱敏内容」。请确认已去除客户名称、人员、内部报价及其他敏感信息。'))return
  copied.value=await copy(item.data.reusable)
}
const empty:Record<SalesKind,string>={
  profile:'补充关键人、项目背景、竞争情况和决策依据。',retro:'记录成败、经验与交接，单独保留可复用的脱敏内容。',
  log:'记录一次沟通，关联任务、听记、消息或附件。',assignment:'把工作交给同事或数字员工，按原单跟进交付、退回与采纳。',
  promise:'记录谁负责、何时交付、谁来确认。',bid:'从资料库提取条款，或手动添加原文和出处。',poc:'明确环境、目标和统计口径，再记录实测与验收。'
}
</script>
<template>
  <div class="record-space">
    <div class="record-bar">
      <div role="group" aria-label="记录类型" class="record-types">
        <button v-for="k in kinds" :key="k" :aria-pressed="kind===k" @click="selectKind(k)">{{label(k)}} <small>{{active(k).length}}</small></button>
      </div>
      <div class="controls">
        <UiButton v-if="kind==='bid'" @click="emit('doc')">从资料库提取</UiButton>
        <UiButton v-if="!archivedProfile" variant="primary" @click="emit('create',kind)">＋ {{kind==='log'?'记工作':labels[kind]}}</UiButton>
        <RouterLink v-if="kind==='retro'" class="ui-button" :to="{name:'reviews',query:{kind:'project',projectId}}">查看历史复盘</RouterLink>
      </div>
    </div>
    <div class="record-layout">
      <aside>
        <div class="find"><input v-model.trim="q" placeholder="检索本组" aria-label="搜索项目记录" type="search" maxlength="200">
          <UiSelect label="记录范围" v-model="filter" :options="filters" compact/>
        </div>
        <div class="record-list">
          <button v-for="r in matches" :key="r.id" :aria-pressed="r.id===current?.id" @click="choose(r)">
            <span class="row-top">
              <small :class="{warn:r.attention||r.issues?.length,done:['confirmed','approved','passed','reviewed'].includes(r.phase)}">{{r.archived?'已归档':r.replacedBy?'已被替代':r.attention||r.label}}</small>
              <small v-if="r.issues?.length">{{r.issues.length}} 项提示</small>
            </span>
            <strong>{{r.title}}</strong><span>{{summary(r)}}</span>
          </button>
          <p v-if="!matches.length" class="muted">{{filter==='archived'?'暂无归档记录':'暂无匹配记录'}}</p>
        </div>
      </aside>
      <section v-if="current" ref="detail" class="record-info" :key="current.id">
        <header>
          <div><small>{{current.label}} · {{current.code}} · 更新于 {{timeLabel(current.updatedAt)}}</small><h2>{{current.title}}</h2></div>
          <UiButton v-if="canEdit(current)" @click="emit('edit',current)">编辑</UiButton>
        </header>
        <div v-if="mainActions.length||kind==='assignment'||current.data.reusable||kind==='log'&&!current.archived&&!current.replacedBy&&current.data.visibility!=='personal'" class="controls">
          <UiButton v-if="kind==='log'&&!current.archived&&!current.replacedBy&&current.data.visibility!=='personal'" @click="emit('derive',current,'promise')">据此记承诺</UiButton>
          <UiButton v-if="kind==='promise'&&!current.archived&&current.phase==='open'" @click="emit('derive',current,'assignment')">安排协作</UiButton>
          <UiButton v-if="kind==='assignment'&&!current.archived" @click="emit('act',current,'share')">预览协作单</UiButton>
          <UiButton v-if="kind==='assignment'&&current.data.mode==='model'&&mainActions.includes('submit')" @click="emit('act',current,'run')">生成成果</UiButton>
          <UiButton v-for="(act,i) in mainActions" :key="act" :variant="i?'secondary':'primary'" @click="emit('act',current,act)">{{actions[act]}}</UiButton>
          <UiButton v-if="current.data.reusable" @click="reusable(current)">复制脱敏内容</UiButton>
          <small role="status">{{copied}}</small>
        </div>
        <p v-if="current.replacedBy" class="warn">已被新记录替代，简报采用新结论。</p>
        <p v-if="current.basis" :class="{warn:current.basis.changed}">
          {{current.basis.missing?'依据已归档，请编辑承诺，或退回后调整依据。':(current.basis.changed?'依据已变化，请复核 · ':'承诺依据 · ')+current.basis.title}}
        </p>
        <p v-if="current.data.visibility==='personal'" class="muted">个人备忘，仅在本人的项目记录中查看。</p>
        <p v-if="current.linkedPromise" :class="{warn:current.linkedPromise.atRisk}">
          关联承诺 · {{current.linkedPromise.title}} · {{current.linkedPromise.due}}
          {{current.linkedPromise.atRisk?' · 请核对交付时间是否影响承诺':''}}
        </p>
        <p v-if="current.issues?.length" class="warn">{{current.issues.join(' · ')}}</p>
        <dl>
          <template v-for="f in recordFields(kind,current.data)" :key="f.key">
            <template v-if="current.data[f.key]"><dt>{{f.label}}</dt><dd>{{display(f,current.data[f.key])}}</dd></template>
          </template>
          <template v-if="current.delivery"><dt>交付记录</dt><dd>{{current.delivery}}</dd></template>
          <template v-if="current.review"><dt>确认意见</dt><dd>{{current.review}}</dd></template>
          <template v-if="current.lastNote&&![current.delivery,current.review].includes(current.lastNote)"><dt>处理说明</dt><dd>{{current.lastNote}}</dd></template>
          <template v-if="current.taskId"><dt>关联任务</dt><dd><RouterLink v-if="!current.taskLost" :to="{name:'tasks',state:{homeTask:current.taskId}}">#{{current.taskNumber}} 查看任务 ›</RouterLink><span v-else>已删除或已转移</span></dd></template>
        </dl>
        <details v-if="current.refs.length||current.receipt" class="evidence" :open="current.refs.some(x=>x.stale)">
          <summary>关联资料与回执</summary>
          <blockquote v-for="r in [...current.refs,...(current.receipt?[current.receipt]:[])]" :key="r.kind+r.id+String(r.position)+r.quote">
            <small v-if="r.stale" class="warn">资料已变化或本机未建索引，请重新核对。</small>
            <template v-else>
              <RouterLink v-if="r.kind==='meeting'" :to="{name:'meetings',query:{id:r.id}}">{{r.title}} ›</RouterLink>
              <RouterLink v-else-if="r.kind==='attachment'" :to="{name:'projects',query:{project:projectId,section:'documents',document:r.id,part:r.position}}">{{r.title}} · {{r.location}} ›</RouterLink>
              <RouterLink v-else-if="r.kind==='message'" :to="{name:'messages',query:{id:r.id,group:r.group,page:r.page}}">{{r.title}} ›</RouterLink>
              <small v-else>{{r.title}}</small>
              <p>{{r.quote}}</p>
            </template>
          </blockquote>
        </details>
        <footer>
          <button @click="timeline(current)" :disabled="busy">{{history?'收起历史':'查看历史'}} · {{current.revision}}</button>
          <button v-if="available(current).includes('cancel')" @click="emit('act',current,'cancel')">取消事项</button>
          <button v-if="!current.archived" @click="emit('act',current,'archive')">归档</button>
        </footer>
        <p v-if="error" role="alert">{{error}}</p>
        <details v-for="entry in history" :key="entry.version" class="version">
          <summary>{{entry.action}} · {{entry.actor}} · {{timeLabel(entry.at)}} · 第 {{entry.revision}} 版</summary>
          <p v-if="entry.note">{{entry.note}}</p>
          <p v-if="entry.receipt">{{entry.receipt.stale?'回执来源已失效':entry.receipt.quote}}</p>
          <template v-if="entry.snapshot">
            <strong>{{entry.snapshot.title}}</strong>
            <template v-for="f in recordFields(kind,entry.snapshot.data)" :key="f.key"><p v-if="entry.snapshot.data[f.key]">{{f.label}} · {{display(f,entry.snapshot.data[f.key])}}</p></template>
          </template>
        </details>
      </section>
      <EmptyState v-else :title="q||filter!=='all'?'没有符合条件的记录':'暂无'+label(kind)" :detail="empty[kind]">
        <UiButton v-if="archivedProfile&&filter!=='archived'" @click="filter='archived';q=''">查看归档档案</UiButton>
      </EmptyState>
    </div>
  </div>
</template>
<style scoped>
.record-space{container-type:inline-size;min-width:0;line-height:1.65;font-size:13px;overflow-wrap:anywhere}
.record-bar,.controls,.record-types,.record-info header,.row-top,footer,.find{display:flex;gap:8px;align-items:center;flex-wrap:wrap}
.record-bar,.record-info header,.row-top{justify-content:space-between}
.record-bar{padding-bottom:14px;border-bottom:1px solid var(--line)}
.record-types{gap:4px}
.record-space button:not(.ui-button){background:none;border:0;border-radius:7px;color:var(--muted);font:inherit;cursor:pointer;padding:6px 10px}
.record-types button[aria-pressed=true]:not(.ui-button){background:var(--active);color:var(--accent);font-weight:600}
.record-space button:not(.ui-button):hover{background:var(--control-hover);color:var(--text)}
.record-layout{display:grid;grid-template-columns:minmax(275px,31%) minmax(0,1fr);gap:clamp(16px,2.5cqi,34px);padding-top:16px}
aside{border-right:1px solid var(--line);padding-right:16px;min-width:0}
.find{gap:7px;flex-wrap:nowrap}
.find input{min-width:70px;flex:1;height:34px;padding:6px 9px;font-size:13px}
.find :deep(.picker-trigger){height:34px;min-width:100px}
.record-list{display:grid;gap:3px;max-height:60vh;overflow-y:auto;overscroll-behavior:contain;margin-top:8px}
.record-list button:not(.ui-button){display:grid;text-align:left;gap:3px;padding:12px;min-width:0;border-bottom:1px solid var(--line);border-radius:0}
.record-list button[aria-pressed=true]:not(.ui-button){box-shadow:inset 3px 0 var(--accent);border-radius:8px;background:color-mix(in srgb,var(--accent) 11%,var(--panel));border-color:transparent}
.record-list strong{font-size:14px;color:var(--text);display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden}
.record-list button>span:last-child{font-size:12px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
small,.version{font-size:12px;color:var(--muted)}
.warn{color:var(--amber)}.done{color:var(--green)}
.record-info{display:grid;align-content:start;gap:16px;min-width:0}
.record-info header>div{flex:1;min-width:160px}
.record-info h2{margin:3px 0 0;font-size:19px;line-height:1.45}
.record-info dl{margin:0;display:grid;grid-template-columns:100px minmax(0,1fr);gap:12px;line-height:1.8}
dt{color:var(--muted)}
dd{font-size:14px;white-space:pre-wrap;margin:0}
details{line-height:1.8}
summary{color:var(--accent);font-size:13px;cursor:pointer}
blockquote{margin:8px 0 0;border-left:2px solid var(--accent);padding:3px 12px}
.record-info p{margin:0;white-space:pre-wrap}
footer{border-top:1px solid var(--line);padding-top:9px;gap:2px}
footer button:first-child{margin-right:auto}
@container(max-width:700px){
  .record-layout{grid-template-columns:minmax(0,1fr)}
  aside{border:0;padding:0}
  .record-list{max-height:210px}
  .record-info{border-top:1px solid var(--line);padding-top:14px}
}
@container(max-width:410px){
  .record-info dl{grid-template-columns:1fr;gap:4px}
  dd{margin-bottom:9px}
  .record-types{gap:1px}
  .record-types button:not(.ui-button){padding:5px 7px}
}
</style>
