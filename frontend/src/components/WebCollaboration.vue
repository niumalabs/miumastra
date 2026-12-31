<script setup lang="ts">
import {computed,onMounted,ref} from 'vue'
import {requestWorkspaceJson} from '../api/transport'
import {useWorkspace} from '../stores/workspace'
import UiButton from './UiButton.vue'

type Invite={path:string;proof?:string}
type Overview={
  members:{id:string;name:string;role:string;project:string;active:boolean;feishuLinked:boolean}[]
  requests:{id:string;title:string;detail:string;recipient:string;memberId:string|null;reply?:{text:string};status:string}[]
  features:{feishu:boolean}
}
const emit=defineEmits<{close:[]}>()
const store=useWorkspace(),dialog=ref<HTMLDialogElement>(),state=ref<Overview>(),busy=ref(false),error=ref('')
const tab=ref<'requests'|'members'>('requests'),limit=ref(12),invite=ref<Invite>()
const taskId=ref(''),memberId=ref(''),guestName=ref(''),detail=ref(''),name=ref(''),project=ref(''),role=ref('')
let pending:{signature:string;id:string}|undefined
const tasks=computed(()=>(store.data?.tasks??[]).filter(t=>!t.deletedAt))
const api=<T,>(path:string,body?:object)=>requestWorkspaceJson<T>('/api/collab/'+path,body)
async function load(){state.value=await api<Overview>('overview')}
async function run(action:()=>Promise<void>){
  if(busy.value)return
  busy.value=true;error.value=''
  try{await action()}catch(e){error.value=e instanceof Error?e.message:'协作请求失败，请刷新后再试。'}
  finally{busy.value=false}
}
function command(path:string,id:string){
  if(path==='members/revoke'&&!confirm('撤销此联系人的访问权限？'))return
  void run(async()=>{
    const result=await api<Invite>(path,{id})
    if(result.path)invite.value=result
    await load()
    if(invite.value?.path)dialog.value?.querySelector(".scroll")?.scrollTo(0,0)
  })
}
function addMember(){
  void run(async()=>{
    invite.value=await api<Invite>('members',{name:name.value,project:project.value,role:role.value})
    name.value=project.value=role.value=''
    await load()
    if(invite.value?.path)dialog.value?.querySelector(".scroll")?.scrollTo(0,0)
  })
}
function submit(){
  const task=tasks.value.find(t=>t.id===taskId.value)
  if(!task)return
  void run(async()=>{
    const body={taskId:task.id,title:task.title,detail:detail.value,memberId:memberId.value,guestName:guestName.value}
    const signature=JSON.stringify(body)
    if(pending?.signature!==signature)pending={signature,id:crypto.randomUUID()}
    invite.value=await api<Invite>('requests',{...body,clientId:pending.id})
    pending=undefined;detail.value=guestName.value=''
    await load()
    if(invite.value?.path)dialog.value?.querySelector(".scroll")?.scrollTo(0,0)
  })
}
const link=computed(()=>invite.value?.path?location.origin+invite.value.path:'')
onMounted(()=>{dialog.value?.showModal();void run(load)})
</script>
<template>
  <dialog class="web-collab" ref="dialog" aria-label="外部协作" @close="emit('close')" @cancel="busy&&$event.preventDefault()">
    <header><h2>外部协作</h2><UiButton :disabled="busy" @click="run(load)">刷新</UiButton>
      <UiButton :disabled="busy" aria-label="关闭" @click="dialog?.close()">关闭</UiButton>
    </header>
    <div class="scroll" :aria-busy="busy">
      <p v-if="error" role="alert">{{error}}</p>
      <p v-if="busy" role="status">正在处理…</p>
      <section v-if="link" class="invite">
        <strong>协作链接</strong><input :value="link" readonly aria-label="协作链接" @focus="($event.target as HTMLInputElement).select()">
        <p v-if="invite?.proof">请单独发送校验码，3 天内有效。<br><code>{{invite.proof}}</code></p>
        <UiButton @click="invite=undefined">收起</UiButton>
      </section>
      <template v-if="state">
        <nav><UiButton :aria-pressed="tab==='requests'" @click="tab='requests';limit=12">协作请求 {{state.requests.length}}</UiButton>
          <UiButton :aria-pressed="tab==='members'" @click="tab='members';limit=12">联系人 {{state.members.length}}</UiButton></nav>
        <template v-if="tab==='requests'">
          <form :inert="busy" @submit.prevent="submit">
            <label>关联任务<select required v-model="taskId"><option disabled value="">选择任务</option><option v-for="t in tasks" :value="t.id" :key="t.id">{{t.title}}</option></select></label>
            <label>接收人<select v-model="memberId"><option value="">临时访客</option><option v-for="m in state.members.filter(m=>m.active)" :key="m.id" :value="m.id">{{m.name}} · {{m.project}}</option></select></label>
            <label v-if="!memberId">访客姓名<input required maxlength="80" v-model.trim="guestName"></label>
            <label>共享正文<textarea required maxlength="3000" rows="3" v-model.trim="detail" placeholder="对方只能看到任务标题和这段正文"></textarea></label>
            <UiButton variant="primary" type="submit" :disabled="busy||!taskId||!detail||(!memberId&&!guestName)">创建协作请求</UiButton>
          </form>
          <p v-if="!state.requests.length">暂无请求，创建后可复制链接交给对方。</p>
          <section v-for="r in state.requests.slice(0,limit)" :key="r.id">
            <strong>{{r.title}}</strong><span>{{r.recipient}} · {{r.status==='reviewed'?'已审阅':r.reply?'已回复':'待回复'}}</span>
            <p>{{r.detail}}</p><p v-if="r.reply">回复 · {{r.reply.text}}</p>
            <UiButton v-if="r.reply&&r.status!=='reviewed'" :disabled="busy" @click="command('requests/review',r.id)">标记已审阅</UiButton>
            <UiButton v-if="!r.memberId&&!r.reply" :disabled="busy" @click="command('requests/invite',r.id)">重新生成邀请</UiButton>
            <UiButton v-if="r.memberId&&!r.reply&&state.features.feishu" :disabled="busy" @click="command('requests/notify',r.id)">通知飞书联系人</UiButton>
          </section>
        </template>
        <template v-else>
          <form :inert="busy" @submit.prevent="addMember">
            <label>姓名<input v-model.trim="name" required maxlength="80"></label>
            <label>项目<input v-model.trim="project" required maxlength="80"></label>
            <label>角色<input v-model.trim="role" required maxlength="80"></label>
            <UiButton type="submit" variant="primary" :disabled="busy">邀请联系人</UiButton>
          </form>
          <section v-for="m in state.members.slice(0,limit)" :key="m.id">
            <strong>{{m.name}} · {{m.project}}</strong><span>{{m.role}} · {{m.active?'已加入':'未加入'}}{{m.feishuLinked?' · 已绑定飞书':''}}</span>
            <nav><UiButton :disabled="busy" @click="command('members/invite',m.id)">重新邀请</UiButton>
            <UiButton v-if="m.active" :disabled="busy" @click="command('members/revoke',m.id)">撤销访问</UiButton></nav>
          </section>
        </template>
        <UiButton v-if="state[tab].length>limit" @click="limit+=12">显示更多</UiButton>
      </template>
    </div>
  </dialog>
</template>
<style scoped>
.web-collab{width:min(600px,94vw);padding:0;background:var(--panel,#1d1d27);color:inherit;border:1px solid var(--line);border-radius:16px}
.web-collab[open]{display:flex;flex-direction:column;max-height:90dvh}
.web-collab::backdrop{background:#080812ad}
header,nav{display:flex;align-items:center;gap:10px;flex-wrap:wrap}
h2,p{margin:0}h2{font-size:18px;margin-right:auto}
header{padding:12px 18px;border-bottom:1px solid var(--line)}
.scroll{overflow:auto;overscroll-behavior:contain;padding:18px;display:grid;gap:18px;overflow-wrap:anywhere}
form,section,label{display:grid;gap:10px;min-width:0}form,section{border-top:1px solid var(--line);padding-top:14px}
label{gap:4px}section span,label{color:var(--muted);font-size:13px}
input,textarea,select{width:100%;min-width:0;color:inherit;font:inherit;border:1px solid var(--line);background:#17171f;padding:9px;border-radius:8px}
button{justify-self:start}button[aria-pressed=true],code{color:var(--accent,#b1a4fb)}
p{white-space:pre-wrap}p[role=alert]{color:#ff9aaf}.invite{border:1px solid var(--line);border-radius:10px;padding:12px}
</style>
