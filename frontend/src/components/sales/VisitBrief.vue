<script setup lang="ts">
import TaskLink from '../TaskLink.vue'
import {computed,ref} from 'vue'
import {useWorkspace} from '../../stores/workspace'
import BriefPage from './BriefPage.vue'
import {shortDay} from '../../composables/dates'
import type {Brief,Hit} from '../../api/sales'
import {copy} from './model'
import WorkspaceIcon from '../WorkspaceIcon.vue'
import UiButton from '../UiButton.vue'
const props=defineProps<{brief:Brief}>()
const emit=defineEmits<{open:[id:string];document:[id:string];add:[];log:[]}>()
const store=useWorkspace()
const blocks=computed(()=>[
  {title:'已达共识',tone:'green',items:props.brief.decisions},
  {title:'客户需求',tone:'blue',items:props.brief.needs},
  {title:'风险与依赖',tone:'amber',items:props.brief.risks}
].filter(b=>b.items.length))
const quiet=computed(()=>!blocks.value.length&&!props.brief.changes.length&&!props.brief.progress.length&&!props.brief.latest.length)
const copied=ref('')
function route(r:Hit){
  return r.kind==='message'?{name:'messages',query:{group:r.group,id:r.id,page:r.page}}:{name:'meetings',query:{id:r.id}}
}
function task(n:number){return {name:'tasks',query:{q:'#'+n,edit:'1'}}}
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
    b.totals&&Object.entries(b.totals).some(([k,count])=>count>b[k as keyof typeof b.totals].length)?'以上为各组首页摘要，完整记录可在项目简报中翻页查看。':'',
    '建议确认',...b.questions.map((q,i)=>(i+1)+'. '+q)]
  copied.value=await copy(lines.filter(Boolean).join('\n'))
}
</script>
<template>
  <section class="visit">
    <header>
      <h2><WorkspaceIcon name="calendar"/>拜访简报 <small>{{brief.today}}</small></h2>
      <div class="tools">
        <small v-if="copied" role="status">{{copied}}</small>
        <UiButton title="复制各组首页摘要和建议确认的问题" @click="copyBrief"><WorkspaceIcon name="copy"/>复制内部简报</UiButton>
        <UiButton :disabled="store.busy||store.editing" @click="emit('add')">＋ 记承诺</UiButton>
        <UiButton class="record" variant="primary" :disabled="store.busy||store.editing" @click="emit('log')"><WorkspaceIcon name="edit"/>记工作</UiButton>
      </div>
    </header>
    <div class="visit-grid" :class="{quiet}">
      <div class="visit-main">
        <p v-if="brief.profile.background||brief.project.summary" class="intro">{{brief.profile.background||brief.project.summary}}</p>
        <section v-if="brief.changes.length||blocks.length">
          <h3><WorkspaceIcon name="chat"/>上次沟通要点</h3>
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
          <BriefPage :brief="brief" section="progress" v-slot="{items,total}">
            <h3><WorkspaceIcon name="pulse"/>任务进展 <small>{{total}}</small></h3>
            <TaskLink v-for="(r,i) in items" :key="r.id" :to="task(r.numbers[0])" class="communication" :title="r.excerpt">
              <time :class="{repeat:i>0&&items[i-1].date===r.date}" :datetime="r.date">{{shortDay(r.date,brief.today)}}</time>
              <strong>{{r.title}}</strong><span>{{r.excerpt}}</span><WorkspaceIcon name="right"/>
            </TaskLink>
          </BriefPage>
        </section>
        <section v-if="brief.latest.length">
          <BriefPage :brief="brief" section="latest" v-slot="{items,total}">
            <h3><WorkspaceIcon name="chat"/>最近沟通 <small>{{total}}</small></h3>
            <RouterLink v-for="(m,i) in items" :key="m.kind+m.id" class="communication" :title="m.excerpt" :to="route(m)">
              <time :class="{repeat:i>0&&items[i-1].date===m.date}" :datetime="m.date">{{shortDay(m.date,brief.today)}}</time>
              <strong>{{m.kind==='message'?m.excerpt:m.title}}</strong><span>{{m.kind==='message'?m.title:m.excerpt}}</span><WorkspaceIcon name="right"/>
            </RouterLink>
          </BriefPage>
        </section>
        <section v-if="quiet" class="first-contact">
          <div><h3><WorkspaceIcon name="chat"/>还没有沟通记录</h3>
            <p class="empty">点击「记工作」记录需求，或关联听记和消息。{{!brief.promises.length?'目前没有未结承诺。':''}}</p>
          </div>
        </section>
        <section v-if="brief.promises.length">
          <BriefPage :brief="brief" section="promises" v-slot="{items,total}">
            <h3><WorkspaceIcon name="transfer"/>双方未结承诺 <small>{{total}}</small></h3>
            <button v-for="p in items" :key="p.id" class="promise" @click="emit('open',p.id)">
              <span :class="p.party==='ours'?'blue':'green'">{{p.party==='ours'?'我方':'客户方'}}</span>
              <strong>{{p.title}}<small>{{p.owner}} · {{p.changed?'依据有变，待复核':p.phase==='delivered'?'已交付，待验收':'待交付'}}</small></strong>
              <time :class="{late:p.due<brief.today&&p.phase==='open'}">{{p.due}}</time>
            </button>
          </BriefPage>
        </section>
      </div>
      <aside>
        <section class="ask"><h3><WorkspaceIcon name="target"/>这次建议确认</h3>
          <ol><li v-for="(q,i) in brief.questions" :key="q"><b>0{{i+1}}</b><span>{{q}}</span></li></ol>
        </section>
        <section v-if="brief.next.length" class="next-actions">
          <BriefPage :brief="brief" section="next" v-slot="{items,total}">
            <h3><WorkspaceIcon name="checkcircle"/>下一步 <small>{{total}}</small></h3>
            <TaskLink v-for="t in items" :key="t.number" :to="task(t.number)" class="task" :title="t.title">
              <small>#{{t.number}}</small>
              <span>{{t.title}}</span>
              <time v-if="t.due" :datetime="t.due" :class="{late:t.due<brief.today,today:t.due===brief.today}">{{t.due===brief.today?'今天':t.due.slice(5)}}</time>
              <WorkspaceIcon name="right"/>
            </TaskLink>
          </BriefPage>
        </section>
        <section v-if="brief.materials.length">
          <BriefPage :brief="brief" section="materials" v-slot="{items,total}">
            <h3><WorkspaceIcon name="folder"/>项目资料 <small>{{total}}</small></h3>
            <button v-for="m in items" :key="m.id+':'+m.position" class="material" @click="emit('document',m.id)">{{m.title}} <small>{{m.location}} ›</small></button>
          </BriefPage>
        </section>
      </aside>
    </div>
  </section>
</template>
<style scoped>
.visit{container-type:inline-size;overflow-wrap:anywhere}
header,.tools,.task,.promise{display:flex;align-items:center;gap:10px}
header{justify-content:space-between;margin:0 0 18px;flex-wrap:wrap}.tools{flex-wrap:wrap}
.visit-grid{display:grid;grid-template-columns:minmax(0,1.55fr) minmax(280px,1fr);gap:16px}
.visit-main,aside{display:grid;align-content:start;gap:14px;line-height:1.7;min-width:0}
.visit-grid section,.intro{border-radius:12px;background:var(--surface);border:1px solid var(--line);padding:15px 18px;min-width:0}
.visit-grid .ask{background:linear-gradient(125deg,color-mix(in srgb,var(--accent) 10%,var(--surface)),var(--surface));border-color:color-mix(in srgb,var(--accent) 25%,var(--line))}
h2,h3{display:flex;gap:9px;align-items:center;flex-wrap:wrap}
@container(max-width:440px){
  .tools{gap:6px;width:100%}
  .tools small{width:100%}
  .tools .ui-button{flex:1 0 auto;padding-inline:7px;font-size:12px;gap:4px}
}
h2 small,h3 small{font-variant-numeric:tabular-nums}
svg{width:16px;height:16px;flex:none}
h2 svg,h3 svg{color:var(--accent)}
.next-actions h3 svg{color:var(--green)}
.task svg{width:14px;color:var(--muted)}
.task time{font-variant-numeric:tabular-nums;white-space:nowrap}
.task .today{color:var(--amber)}
.task span{display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden;overflow-wrap:anywhere}
.first-contact h3{margin:0 0 5px}
.visit-grid.quiet{grid-template-columns:minmax(0,1.2fr) minmax(0,1fr);grid-template-rows:auto 1fr;gap:14px 16px}
.quiet aside{display:contents}
.quiet .visit-main{grid-column:1;grid-row:1}
.quiet .next-actions{grid-column:1;grid-row:2;align-self:start}
.quiet .ask{grid-column:2;grid-row:1/3;align-self:start}
.quiet aside section:not(.ask,.next-actions){grid-column:2}
.visit-grid.quiet:has(.material){grid-template-rows:auto auto}
.visit-grid.quiet:has(.material) .ask{grid-row:1}
@container(max-width:720px){
  .visit-grid.quiet{display:flex;flex-direction:column}
  .quiet .ask{align-self:stretch}
  .quiet .next-actions{align-self:stretch;order:1}
  .visit-grid section,.intro{padding:14px}
  .visit-grid .ask{order:2}
}
h2,h3,ol,p{margin:0}
h2{font-size:18px}h3{font-size:14px;margin-bottom:9px}
small,.empty,time{color:var(--muted);font-size:12px;font-weight:500}
.intro{font-size:14px;line-height:1.9;white-space:pre-wrap}
.ask h3,.ask b{color:var(--accent)}
ol{padding:0;list-style:none;display:grid;gap:12px}
li{display:grid;grid-template-columns:25px minmax(0,1fr);gap:6px;font-size:14px}
li b{font-variant-numeric:tabular-nums;font-size:12px;line-height:2}
.block{display:grid;grid-template-columns:86px minmax(0,1fr);align-items:baseline;gap:6px;border-top:1px solid var(--line)}
.block b,.promise>span{font-size:12px;flex:none}
.amber{color:var(--amber)}.green{color:var(--green)}.blue{color:var(--blue)}.late{color:var(--red)}
button:not(.ui-button),a{color:var(--text);background:none;border:0;text-align:left;font:inherit;font-size:13px;line-height:1.7;text-decoration:none;cursor:pointer;width:100%;padding:8px 0}
button:not(.ui-button):hover{color:var(--accent)}
a:focus-visible,button:focus-visible{outline:2px solid var(--accent);outline-offset:-2px}
.visit-grid a{border-radius:8px;padding:10px;margin-inline:-8px;width:calc(100% + 16px);transition:background .15s ease}
.visit-grid a:is(:hover,:focus-visible){background:var(--active);color:var(--text);text-decoration:none}
.visit-grid a:is(:hover,:focus-visible) svg,.material small{color:var(--accent)}
.visit-grid section{container-type:inline-size}
.visit-grid a.communication{display:grid;grid-template-columns:78px minmax(0,1fr) 14px;gap:2px 10px;align-items:baseline;padding:8px;margin-block:0}
.communication+.communication{border-top:1px solid var(--line);border-radius:0}
.communication time{font-variant-numeric:tabular-nums;white-space:nowrap;grid-row:1/3}
.communication time.repeat{visibility:hidden}
.communication strong{font-weight:600;line-height:1.55}
.communication span{grid-column:2;color:var(--muted);font-size:12px}
.communication svg{grid-column:3;grid-row:1/3;align-self:center;width:14px;color:var(--muted)}
.communication :is(strong,span),.block button span{display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden}
@container(max-width:465px){
 .visit-grid a.communication{grid-template-columns:minmax(0,1fr) 14px;gap:2px 7px}
 .communication :is(time,strong,span){grid-column:1;grid-row:auto}
 .communication time.repeat{display:none}
 .communication svg{grid-column:2;grid-row:1/4}
}
.block button{display:grid;grid-template-columns:minmax(0,1fr) auto;column-gap:16px;row-gap:4px;align-items:baseline}
.block button small{white-space:nowrap;grid-row:1;grid-column:2;font-variant-numeric:tabular-nums}
.block button span{color:var(--muted);grid-column:1/-1}
@container(max-width:450px){.block button{grid-template-columns:1fr}.block button small{grid-column:auto;grid-row:auto}}
.promise,.material{border-top:1px solid var(--line)!important}
.visit-grid a+a{margin-top:3px}
.promise time,.task small{white-space:nowrap}
.promise strong,.task span{flex:1;min-width:0}.promise small{display:block}
@container(max-width:720px){.visit-grid{grid-template-columns:minmax(0,1fr)}.block{grid-template-columns:1fr;padding-top:8px;gap:0}}
</style>
