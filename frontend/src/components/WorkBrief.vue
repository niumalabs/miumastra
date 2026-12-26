<script setup lang="ts">
import {ref,watch,computed} from 'vue'
import type {RouteLocationRaw} from 'vue-router'
import {requestWorkspaceJson as post} from '../api/transport'
import UiButton from './UiButton.vue'
const props=defineProps<{facts:{text:string,to:RouteLocationRaw}[]}>()
const items=computed(()=>props.facts.slice(0,20).map(f=>f.text.slice(0,400)))
const expanded=ref(false)
const pending=ref(false),error=ref(''),target=ref(''),label=ref('')
const advice=ref<{ref:string,advice:string}[]>([])
const signature=computed(()=>JSON.stringify(items.value))
watch(signature,()=>{advice.value=[];target.value='';error.value=''})
async function generate(){
 const initial=signature.value
 pending.value=true
 error.value=''
 try{
   if(!target.value){
     const route=await post<{target:string,host:string,label:string}>('/api/tasks/brief-target',{})
     if(initial!==signature.value)return
     if(!route.target)throw Error('请在模型设置中指定日报模型')
     target.value=route.target;label.value=route.label+' · '+route.host
   }else{
     const data=await post<typeof advice.value>('/api/tasks/brief',{target:target.value,items:items.value})
     if(initial===signature.value)advice.value=data
     target.value=''
   }
 }catch(e){target.value='';error.value=(e as Error).message}
 finally{pending.value=false}
}
</script>
<template>
<details class="brief" @toggle="expanded=($event.currentTarget as HTMLDetailsElement).open">
 <summary>跟进与简报 <span>{{facts.length}} 条线索</span></summary>
 <p v-if="!facts.length">当前没有需要跟进的事项。</p>
 <template v-else-if="expanded">
  <div v-for="a in advice" :key="a.ref" class="advice"><RouterLink :to="facts[Number(a.ref)-1].to">依据 {{a.ref}} ›</RouterLink> {{a.advice}}</div>
  <div class="facts"><RouterLink v-for="(f,i) in facts" :key="i" :to="f.to">{{i+1}} · {{f.text}}</RouterLink></div>
  <p v-if="target">将上方前 {{items.length}} 条线索发给 {{label}}，每条最多 400 字，不发送任务描述和消息原文。</p>
  <UiButton :loading="pending" @click="generate">{{pending?'处理中…':target?'确认发送并生成':'生成 AI 工作简报'}}</UiButton>
  <UiButton v-if="target&&!pending" @click="target=''">取消</UiButton>
  <p role="status">{{error}}</p>
 </template>
</details>
</template>
<style scoped>
summary{cursor:pointer;font-weight:600}span,p{color:var(--muted);font-weight:400}span{margin-left:8px}
.facts{display:grid;max-height:32vh;overflow:auto;margin:10px 0}
a{color:inherit;overflow-wrap:anywhere;line-height:1.8;padding:3px 0}
a:hover,.advice a{color:var(--accent);text-decoration:underline}.advice{padding-top:10px}button{margin-right:8px}
</style>
