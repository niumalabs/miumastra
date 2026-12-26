<script setup lang="ts">
import {computed,ref} from 'vue'
import {useWorkspace} from '../../stores/workspace'
import type {Brief,Hit} from '../../api/sales'
import {copy} from './model'
import UiButton from '../UiButton.vue'
const props=defineProps<{brief:Brief}>()
const emit=defineEmits<{open:[id:string];document:[id:string];add:[]}>()
const store=useWorkspace()
const blocks=computed(()=>[
  {title:'已达共识',tone:'green',items:props.brief.decisions},
  {title:'客户需求',tone:'blue',items:props.brief.needs},
  {title:'风险与依赖',tone:'amber',items:props.brief.risks}
].filter(b=>b.items.length))
const copied=ref('')
function route(r:Hit){
  return r.kind==='message'?{name:'messages',query:{group:r.group,id:r.id,page:r.page}}:{name:'meetings',query:{id:r.id}}
}
function task(n:number){return {name:'tasks',state:{homeTask:store.data?.tasks.find(t=>t.number===n)?.id||''}}}
const otherChanges=computed(()=>props.brief.changes.filter(x=>!blocks.value.some(g=>g.items.some(v=>v.id===x.id))).slice(0,3))
async function copyBrief(){
  const b=props.brief
  const lines=[b.project.name+' · 拜访简报 · '+b.today,b.profile.background||b.project.summary,
    ...blocks.value.flatMap(block=>block.items.map(x=>block.title+' · '+x.title+(x.detail?'　'+x.detail:''))),
    ...b.changes.filter(x=>!blocks.value.some(g=>g.items.some(v=>v.id===x.id))).map(x=>x.date+' · '+x.title),
    ...b.promises.map(p=>(p.party==='ours'?'我方':'客户方')+' · '+p.owner+' · '+p.title+' · '+p.due+(p.phase==='delivered'?' · 待验收':'')+(p.changed?' · 承诺依据有变':'')),
    ...b.progress.map(x=>x.date+' · '+x.title+' · '+x.excerpt.slice(0,160)),
    ...b.latest.map(x=>x.date+' · '+x.title+' · '+x.excerpt.slice(0,160)),
    ...b.materials.map(x=>'资料 · '+x.title+' '+x.location),
    ...b.next.map(x=>'跟进 #'+x.number+' '+x.title+' '+(x.due||'')),
    '建议确认',...b.questions.map((q,i)=>(i+1)+'. '+q)]
  copied.value=await copy(lines.filter(Boolean).join('\n'))
}
</script>
<template>
  <section class="visit">
    <header><div><h2>拜访简报</h2><small>{{brief.today}} · 根据本项目已关联的记录整理</small></div>
      <div class="tools"><small role="status">{{copied}}</small><UiButton @click="copyBrief">复制内部简报</UiButton><UiButton variant="primary" @click="emit('add')">＋ 记承诺</UiButton></div>
    </header>
    <div class="visit-grid">
      <div class="visit-main">
        <p v-if="brief.profile.background||brief.project.summary" class="intro">{{brief.profile.background||brief.project.summary}}</p>
        <section v-if="brief.changes.length||blocks.length">
          <h3>上次谈到了什么</h3>
          <div v-for="block in blocks" :key="block.title" class="block">
            <b :class="block.tone">{{block.title}}</b>
            <div><button v-for="n in block.items" :key="n.id" @click="emit('open',n.id)">
              <strong>{{n.title}}</strong><span v-if="n.detail">{{n.detail}}</span><small>{{n.date}} ›</small>
            </button></div>
          </div>
          <div v-if="otherChanges.length" class="block">
            <b>最近进展</b>
            <div><button v-for="n in otherChanges" :key="n.id" @click="emit('open',n.id)">
              <strong>{{n.title}}</strong><span v-if="n.detail">{{n.detail}}</span><small>{{n.date}} ›</small>
            </button></div>
          </div>
        </section>
        <section v-if="brief.progress.length">
          <h3>任务进展</h3>
          <RouterLink v-for="r in brief.progress" :key="r.id" :to="task(r.numbers[0])" class="communication">
            <small>{{r.date}} · {{r.title}} ›</small><span>{{r.excerpt}}</span>
          </RouterLink>
        </section>
        <section v-if="brief.latest.length">
          <h3>最近沟通</h3>
          <RouterLink v-for="m in brief.latest" :key="m.kind+m.id" class="communication" :to="route(m)">
            <small>{{m.date}} · {{m.title}} ›</small><span>{{m.excerpt}}</span>
          </RouterLink>
        </section>
        <p v-else-if="!brief.changes.length&&!brief.progress.length" class="empty">还没有沟通记录。点击「记工作」，或在听记、消息中关联这个项目。</p>
        <section>
          <h3>双方未结承诺 <small>{{brief.promiseCount}}</small></h3>
          <button v-for="p in brief.promises" :key="p.id" class="promise" @click="emit('open',p.id)">
            <span :class="p.party==='ours'?'blue':'green'">{{p.party==='ours'?'我方':'客户方'}}</span>
            <strong>{{p.title}}<small>{{p.owner}} · {{p.changed?'依据有变，待复核':p.phase==='delivered'?'已交付，待验收':'待交付'}}</small></strong>
            <time :class="{late:p.due<brief.today&&p.phase==='open'}">{{p.due}}</time>
          </button>
          <p v-if="brief.promiseCount>brief.promises.length" class="empty">已列出最早需跟进的 {{brief.promises.length}} 项，其余请在「跟进与协作」中查看。</p>
          <p v-if="!brief.promises.length" class="empty">暂无未结承诺</p>
        </section>
      </div>
      <aside>
        <section class="ask"><h3>这次建议确认</h3>
          <ol><li v-for="(q,i) in brief.questions" :key="q"><b>0{{i+1}}</b><span>{{q}}</span></li></ol>
        </section>
        <section v-if="brief.next.length">
          <h3>下一步</h3>
          <RouterLink v-for="t in brief.next" :key="t.number" :to="task(t.number)" class="task"><small>#{{t.number}}</small>
            <span>{{t.title}}</span><small v-if="t.due" :class="{late:t.due<brief.today}">{{t.due.slice(5)}}</small>
          </RouterLink>
        </section>
        <section v-if="brief.materials.length">
          <h3>项目资料</h3>
          <button v-for="m in brief.materials" :key="m.id" class="material" @click="emit('document',m.id)">{{m.title}} <small>{{m.location}} ›</small></button>
        </section>
      </aside>
    </div>
  </section>
</template>
<style scoped>
.visit{container-type:inline-size;overflow-wrap:anywhere}
header,.tools,.task,.promise{display:flex;align-items:center;gap:10px}
header{justify-content:space-between;margin:0 0 18px;flex-wrap:wrap}.tools{flex-wrap:wrap}
.visit-grid{display:grid;grid-template-columns:minmax(0,1.55fr) minmax(280px,1fr);gap:clamp(22px,4cqi,54px)}
.visit-main,aside{display:grid;align-content:start;gap:22px;line-height:1.7;min-width:0}
h2,h3,ol,p{margin:0}
h2{font-size:18px}h3{font-size:14px;margin-bottom:9px}
small,.empty,time{color:var(--muted);font-size:12px;font-weight:500}
.intro{font-size:14px;line-height:1.9;white-space:pre-wrap}
.ask{background:linear-gradient(120deg,color-mix(in srgb,var(--accent) 12%,var(--panel)),var(--panel));border:1px solid color-mix(in srgb,var(--accent) 28%,var(--line));border-radius:12px;padding:17px 19px}
.ask h3,.ask b{color:var(--accent)}
ol{padding:0;list-style:none;display:grid;gap:12px}
li{display:grid;grid-template-columns:25px minmax(0,1fr);gap:6px;font-size:14px}
li b{font-variant-numeric:tabular-nums;font-size:12px;line-height:2}
.block{display:grid;grid-template-columns:86px minmax(0,1fr);align-items:baseline;gap:6px;border-top:1px solid var(--line)}
.block b,.promise>span{font-size:12px;flex:none}
.amber{color:var(--amber)}.green{color:var(--green)}.blue{color:var(--blue)}.late{color:var(--red)}
button:not(.ui-button),a{color:var(--text);background:none;border:0;text-align:left;font:inherit;font-size:13px;line-height:1.7;text-decoration:none;cursor:pointer;width:100%;padding:8px 0}
button:not(.ui-button):hover,a:hover{color:var(--accent)}
a.communication{display:grid;gap:3px}
.communication small,.material small{color:var(--accent)}
.communication span,.block button span{display:-webkit-box;-webkit-line-clamp:3;-webkit-box-orient:vertical;overflow:hidden}
.block button{display:grid;grid-template-columns:minmax(0,1fr) auto;column-gap:16px;row-gap:4px;align-items:baseline}
.block button small{white-space:nowrap;grid-row:1;grid-column:2;font-variant-numeric:tabular-nums}
.block button span{color:var(--muted);grid-column:1/-1}
@container(max-width:450px){.block button{grid-template-columns:1fr}.block button small{grid-column:auto;grid-row:auto}}
.promise,.task,.material{border-top:1px solid var(--line)!important}
.promise time,.task small{white-space:nowrap}
.promise strong,.task span{flex:1;min-width:0}.promise small{display:block}
@container(max-width:720px){.visit-grid{grid-template-columns:minmax(0,1fr)}.block{grid-template-columns:1fr;padding-top:8px;gap:0}}
</style>
