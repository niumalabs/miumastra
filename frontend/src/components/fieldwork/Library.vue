<script setup lang="ts">
import PagedRows from '../PagedRows.vue'
import SalesEditor from '../sales/SalesEditor.vue'
import {computed,ref,watch} from 'vue'
import {useRouter} from 'vue-router'
import type {SalesItem} from '../../api/sales'
import {choices,edit,field,errorMessage,projectLink,type Card} from '../../api/fieldwork'
import {useWorkspace} from '../../stores/workspace'
import {useConfirm} from '../use-confirm'
import {copy} from '../sales/model'
import UiButton from '../UiButton.vue'
import UiSelect from '../UiSelect.vue'
import EditRow from './EditRow.vue'
import {useContext} from './useContext'
const q=ref(''),project=ref('')
const {data:desk,error,reload}=useContext('library',()=>({q:q.value,projectId:project.value}))
const keyword=ref(q.value),hits=ref<Card[]>(),busy=ref(false),store=useWorkspace(),confirm=useConfirm()
const editor=ref<{item?:Card;content?:string}>()
const list=computed(()=>hits.value??desk.value?.cards??[])
const delegate=ref<Card>(),router=useRouter()
function delegated(record:SalesItem){
  delegate.value=undefined
  if(record.execution)void router.push(projectLink(record.projectId,record.id))
}
const current=ref(''),page=ref(1),size=6
const card=computed(()=>list.value.find(c=>c.id===current.value)||list.value[(page.value-1)*size])
watch([current,list],()=>{
  const index=list.value.findIndex(c=>c.id===current.value)
  if(index!==-1)page.value=Math.floor(index/size)+1
})
function turn(next:number){page.value=next;current.value=''}
const projects=computed(()=>[{label:'全部项目',value:''},...(desk.value?.pipeline||[]).map(p=>({label:p.name,value:p.projectId}))])
watch(desk,next=>{
  if(next&&hits.value&&!q.value){
    const current=new Set(next.cards.filter(c=>!c.expiry||c.expiry>=next.today).map(c=>c.version))
    hits.value=hits.value.filter(c=>current.has(c.version))
  }
})
function search(text:string){
  page.value=1
  keyword.value=text;q.value=text.trim();hits.value=undefined;current.value=''
}
function saved(){editor.value=undefined;search('');reload()}
async function archive(r:Card){
  if(!await confirm('归档后不再参与检索和推荐。','归档'))return
  try{await edit('card',{},r,true);saved()}catch(e){store.tell(errorMessage(e),true)}
}
async function semantic(){
  busy.value=true
  try{
    const {target}=await choices()
    if(!target)throw Error('请先配置日报模型，或使用本地检索。')
    const text=keyword.value.trim()
    if(!await confirm('发送问题和最多 60 张有效知识卡的标题、关键词及前 250 字给日报模型？'))return
    const res=await field<{cards:Card[]}>('infer',{mode:'search',target,confirmed:true,q:text})
    if(text===keyword.value.trim()){q.value='';hits.value=res.cards;current.value='';page.value=1}
  }catch(e){store.tell(errorMessage(e),true)}
  finally{busy.value=false}
}
</script>
<template>
  <p v-if="error" role="alert">{{error}} <UiButton @click="reload">重试</UiButton></p>
  <template v-if="desk">
  <form class="fw-tools" @submit.prevent="search(keyword)">
    <input v-model="keyword" type="search" placeholder="查方案、案例、验证经验…" aria-label="搜索知识卡" maxlength="240" @search="search(keyword)">
    <UiButton type="submit" :disabled="busy">本地检索</UiButton>
    <UiButton :disabled="busy||!keyword.trim()" @click="semantic">{{busy?'检索中…':'语义检索'}}</UiButton>
    <UiButton variant="primary" @click="editor={}">＋ 知识卡</UiButton>
  </form>
  <div class="fw-grid">
    <aside class="fw-panel">
      <h2>{{hits?'语义匹配':q?'本地匹配':'全部知识'}} · {{list.length}} <UiButton v-if="hits||q" @click="search('')">清空</UiButton></h2>
      <p v-if="desk.expired">{{desk.expired}} 张已过期，不参与推荐与搜索。</p>
      <PagedRows :page="page" @update:page="turn" :rows="list" :size="size" v-slot="{items}">
      <button v-for="c in items" :key="c.id" class="fw-line" :class="{picked:card?.id===c.id}" @click="current=c.id">
        <b>{{c.title}}</b><small>{{c.expiry&&c.expiry<desk.today?'已过期':c.category}}</small>
      </button>
      </PagedRows>
      <p v-if="!list.length">暂无匹配资料，可新建知识卡或从复盘提取经验。</p>
    </aside>
    <div>
      <section class="fw-panel" v-if="card">
        <h2>{{card.title}} <span class="fw-tag">{{card.category}}</span></h2>
        <small>{{card.tags}} {{card.expiry?'有效期至 '+card.expiry:''}}</small>
        <div class="fw-copy">{{card.body}}</div>
        <div class="fw-tools">
          <UiButton :disabled="!!card.expiry&&card.expiry<desk.today" @click="async()=>store.tell(await copy(card!.body))">复制内容</UiButton>
          <UiButton v-if="desk.pipeline.length" :disabled="!!card.expiry&&card.expiry<desk.today" @click="delegate=card">用于协作</UiButton>
          <UiButton @click="editor={item:card}">编辑</UiButton>
          <UiButton @click="archive(card)">归档</UiButton>
        </div>
      </section>
      <section class="fw-panel">
        <h2>项目推荐与成果</h2>
        <UiSelect v-model="project" label="关联项目" :options="projects"/>
        <p v-if="!project">选择项目，按项目概要和最近记录匹配有效知识。</p>
        <p v-else-if="!desk.recommended.length">该项目暂未匹配到有效知识。</p>
        <button class="fw-line" v-for="c in desk.recommended" :key="c.id" @click="search('');current=c.id">{{c.title}} ›</button>
        <PagedRows :rows="desk.reusable" :reset="project" v-slot="{items}">
        <div v-for="r in items" :key="r.id" class="fw-line"><span class="fw-fill">{{r.title}}</span><UiButton @click="editor={content:r.body}">脱敏入库</UiButton></div>
        </PagedRows>
      </section>
    </div>
  </div>
  <SalesEditor v-if="delegate" kind="assignment" :project-id="project" :initial-title="delegate.title"
    :initial-output="delegate.body.length>2000?delegate.body.slice(0,1960)+'…（仅摘录开头，请核对）':delegate.body"
    @cancel="delegate=undefined" @saved="delegated"/>
  <EditRow v-if="editor" kind="card" v-bind="editor" @saved="saved" @cancel="editor=undefined"/>
  </template>
</template>
