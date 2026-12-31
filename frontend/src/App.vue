<script setup lang="ts">
import {syncState} from './api/offline'
import {hasBrowserBackup} from './api/browser-backup'
import { defineAsyncComponent,computed,nextTick,provide,onMounted,onUnmounted,ref,shallowRef,watch } from 'vue'
import { RouterLink,useRoute,useRouter,type RouteLocationNormalizedLoaded } from 'vue-router'
import UpdateRestart from './components/UpdateRestart.vue'
import {useOnlineUpdate} from './stores/online-update'
import UiButton from './components/UiButton.vue'
import WorkspaceIcon from './components/WorkspaceIcon.vue'
import WorkspaceEmblem from './components/WorkspaceEmblem.vue'
import WorkspacePage from './components/WorkspacePage.vue'
import TaskViewTabs from './components/TaskViewTabs.vue'
import TaskDetails from './components/TaskDetails.vue'
import {showTaskKey} from './composables/task-details'
import TaskSearchDialog from './components/TaskSearchDialog.vue'
import SettingsPage from './pages/SettingsPage.vue'
import {useWorkAlerts} from './composables/work-plan'
import { useWorkspace } from './stores/workspace'
import { createWorkspaceRefreshQueue,subscribeWorkspaceEvents } from './api/workspace-live'
import { usePreferences } from './stores/preferences'
import { useCloudPreferences } from './composables/cloud-preferences'
import { taskTabFor, workspaceNav } from './workspace-navigation'
import { listTint } from './workbench/catalog/name-mark'
import { beijing } from './composables/task-focus'
import { scopeTask,taskIsOpen } from './composables/task-views'
import { today,validDay } from './composables/dates'

const store=useWorkspace(),preferences=usePreferences(),route=useRoute(),router=useRouter()
useWorkAlerts()
// Hide only the floating notice. Dialogs still need the underlying error and message.
const noticeVisible=ref(false)
watch(()=>store.noticeVersion,(_,__,onCleanup)=>{
  noticeVisible.value=!!store.notice
  if(store.error||!noticeVisible.value)return
  const timeout=window.setTimeout(()=>{noticeVisible.value=false},4500)
  onCleanup(()=>window.clearTimeout(timeout))
})
const localLaunch=typeof document!=='undefined'&&document.body.dataset.niumaLocalLaunch==='true'
const OfflinePanel=defineAsyncComponent(()=>import('./components/OfflinePanel.vue'))
const web=typeof document!=='undefined'&&document.body.dataset.niumaWeb==='true'
const browserData=web&&hasBrowserBackup()
const externalCollaboration=web&&document.body.dataset.hearingPersonal!=='true'
const WebCollaboration=defineAsyncComponent(()=>import('./components/WebCollaboration.vue'))
const inviteOpen=ref(false)
const update=useOnlineUpdate()
function checkUpdateStatus(){
 if(localLaunch&&store.authenticated&&!document.hidden&&update.state?.supported!==false)void update.run()
}
if(localLaunch)useCloudPreferences(()=>store.authenticated)
const version=typeof document!=='undefined'?document.body.dataset.niumaVersion??'v1.3.0-rc.6':'v1.3.0-rc.6'
const key=ref(''), connected=ref(false), navigationOpen=ref(false),navRef=ref<HTMLElement>()
const navigationToggle=ref<HTMLButtonElement>()
const details=ref<InstanceType<typeof TaskDetails>>()
provide(showTaskKey,target=>details.value?.open(target))
const searchBox=ref<InstanceType<typeof TaskSearchDialog>>()
const settingsDialog=ref<HTMLDialogElement>()
const priorRoute=shallowRef<RouteLocationNormalizedLoaded>()
const activeRoute=computed(()=>route.name==='settings'?priorRoute.value:router.currentRoute.value)
const activeName=computed(()=>String(activeRoute.value?.name??'today'))
const query=computed(()=>activeRoute.value?.query??{})
const isTasks=computed(()=>activeName.value==='tasks')
const listId=computed(()=>isTasks.value&&typeof query.value.list==='string'?query.value.list:'')
const lists=computed(()=>(store.data?.lists??[]).filter(list=>list.deletedAt==null&&list.archivedAt==null))
const allLists=ref(false)
const sidebarLists=computed(()=>{
  if(allLists.value||lists.value.length<=8)return lists.value
  const first=lists.value.slice(0,8)
  const current=lists.value.find(l=>l.id===listId.value)
  if(current&&!first.includes(current))first[7]=current
  return first
})
const currentList=computed(()=>listId.value?(lists.value.find(list=>list.id===listId.value)??store.data?.lists.find(list=>list.id===listId.value)):undefined)
const taskTab=computed(()=>activeRoute.value?taskTabFor(activeRoute.value):'')
const navId=computed(()=>{
  if(listId.value)return currentList.value?.archivedAt?'lists':'list:'+listId.value
  return taskTab.value||activeName.value
})
const navSections=Object.keys(workspaceNav) as (keyof typeof workspaceNav)[]
const sideId=computed(()=>taskTab.value&&!listId.value?'tasks':navId.value)
const sideLinks=['tasks','quadrants','messages','meetings'].map(id=>workspaceNav.tasks.links.find(link=>link.id===id)!)
const sectionId=computed(()=>navId.value.startsWith('list:')||navId.value==='lists'?'tasks':navSections.find(section=>workspaceNav[section].links.some(link=>link.id===navId.value)))
const currentTitle=computed(()=>{
  if(isTasks.value&&!taskTab.value){
    const {scheduled,day,project,meeting,message}=query.value
    if(scheduled==='1'&&validDay(day))return day
    if(listId.value)return currentList.value?.name??'我的清单'
    if(project)return store.data?.projects.find(item=>item.id===project)?.name??'项目任务'
    if(meeting)return '听记关联任务'
    if(message)return '消息关联任务'
  }
  if(navId.value==='inbox')return '待分类'
  return navSections.flatMap(section=>workspaceNav[section].links).find(link=>link.id===navId.value)?.label??
    ({home:'工作总览',operations:'提醒中心',lists:'清单管理'} as Record<string,string>)[navId.value]??'工作台'
})
const tasks=computed(()=>(store.data?.tasks??[]).filter(task=>task.deletedAt===null))
const minute=computed(()=>store.minute)
watch(minute,(now,previous)=>{
  const due=tasks.value.filter(t=>t.snoozeUntil && t.snoozeUntil>previous && t.snoozeUntil<=now && taskIsOpen(t)
    && scopeTask(t,'all',today(),today(),store.data?.lists.find(l=>l.id===t.listId)))
  if(due.length)store.tell(due.length===1?'稍后处理已到时 · '+due[0].title:due.length+' 项任务已恢复至今日')
})
// The sidebar only needs open counts for "我的任务" and individual lists.
const navCounts=computed(()=>{
  const index=new Map((store.data?.lists??[]).map(list=>[list.id,list]))
  const byList=new Map<string,number>()
  let total=0
  const day=today()
  for(const task of tasks.value){
    if(!taskIsOpen(task))continue
    if(task.listId)byList.set(task.listId,(byList.get(task.listId)??0)+1)
    if(scopeTask(task,'all',day,day,index.get(task.listId??'')))total++
  }
  return {total,byList}
})
let timer: ReturnType<typeof setInterval>
let subscription:ReturnType<typeof subscribeWorkspaceEvents>=null
let queue:ReturnType<typeof createWorkspaceRefreshQueue>|null=null
function refresh() {store.minute=beijing();queue?.notify()}
function disconnect() {subscription?.close();subscription=null;queue?.stop();queue=null;connected.value=false}
function subscribe() {
  disconnect()
  if(!store.authenticated||update.restarting)return
  checkUpdateStatus()
  queue=createWorkspaceRefreshQueue({
    canRefresh:()=>store.authenticated&&!store.editing&&!store.busy&&!document.hidden&&!document.activeElement?.matches('input, textarea, select')&&!document.activeElement?.closest('.ui-popover,.picker-panel'),
    refresh:()=>store.refresh(false,true)
  })
  subscription=subscribeWorkspaceEvents({
    onReady:()=>{connected.value=true;refresh()},
    onChanged:refresh,
    onOffline:()=>{connected.value=false;queue?.notify(3000)}
  })
}
const beforeUnload=(event:BeforeUnloadEvent)=>{if(store.editing){event.preventDefault();event.returnValue=''}}
watch(()=>store.authenticated,authenticated=>authenticated?subscribe():disconnect())
watch([()=>store.editing,()=>store.busy],()=>{if(queue?.pending&&!store.editing&&!store.busy)refresh()})
watch(()=>store.data?.legacyLayout,value=>preferences.seedLegacy(value),{immediate:true})
watch([navId,()=>store.authenticated],()=>{
 if(sectionId.value) preferences.expand(sectionId.value)
 if(listId.value||navId.value==='lists')preferences.expandLists()
},{immediate:true})
watch([()=>route.fullPath,()=>store.authenticated],async()=>{
 navigationOpen.value=false
 if(route.name!=='settings'){
   priorRoute.value=router.currentRoute.value
   settingsDialog.value?.close()
 }
 if(!store.authenticated)return
 await nextTick()
 if(route.name==='settings'&&!settingsDialog.value?.open) settingsDialog.value?.showModal()
},{immediate:true})
watch(navId,async()=>{await nextTick();const panel=navRef.value;const button=panel?.querySelector('[aria-current=page]');if(!panel||!button)return
  const nav=panel.getBoundingClientRect(),active=button.getBoundingClientRect()
  if(active.bottom>nav.bottom)panel.scrollTop+=active.bottom-nav.bottom+5
  if(active.top<nav.top)panel.scrollTop-=nav.top-active.top+5
})
function closeSettings(){
 if(store.editing||store.busy){store.tell('请先保存或取消当前设置。',true);return}
 void router.replace(priorRoute.value?.fullPath??{name:'today'})
}
async function toggleNavigation(open:boolean) {
 navigationOpen.value=open
 await nextTick()
 const target=open?navRef.value?.querySelector<HTMLElement>('[aria-current=page]')??navRef.value:navigationToggle.value
 target?.focus({preventScroll:true})
}
function closeAfterNavigation(event:MouseEvent){
 if(navigationOpen.value && event.target instanceof Element && event.target.closest('a[href]'))navigationOpen.value=false
}
function openSearch(){
 if(!store.authenticated||store.busy||store.editing)return
 navigationOpen.value=false
 nextTick(()=>searchBox.value?.show())
}
function keyboard(event:KeyboardEvent){
 if((event.metaKey||event.ctrlKey)&&event.key.toLowerCase()==='k'){event.preventDefault();openSearch()}
 if(event.key==='Escape'&&navigationOpen.value)void toggleNavigation(false)
}
function closeWideNavigation(){
 if(navigationOpen.value&&window.matchMedia('(min-width:641px)').matches)navigationOpen.value=false
}
function resumeWorkspace(){
 if(document.hidden||update.restarting)return
 checkUpdateStatus()
 if(localLaunch&&!store.authenticated){
   // A new launcher tab may have established a valid session since the last check.
   if(!store.checking&&!store.busy&&!store.editing)void store.refresh(true,true)
   return
 }
 if(localLaunch&&(!subscription||subscription.source.readyState===2))subscribe()
 refresh()
}
onMounted(()=>{
 let lastTick=Date.now()
 void store.refresh(true,true)
 timer=setInterval(()=>{
   if(update.restarting)return
   checkUpdateStatus()
   const now=Date.now()
   store.minute=beijing()
   if(localLaunch&&now-lastTick>30000&&!document.hidden){
     if(store.authenticated)subscribe()
     resumeWorkspace()
   }else if(!connected.value||queue?.pending)refresh()
   lastTick=now
 },10000)
 window.addEventListener('resize',closeWideNavigation)
 window.addEventListener('online',resumeWorkspace)
 window.addEventListener('offline',resumeWorkspace)
 window.addEventListener('pageshow',resumeWorkspace)
 window.addEventListener('focus',resumeWorkspace)
 window.addEventListener('beforeunload',beforeUnload)
 window.addEventListener('keydown',keyboard)
 document.addEventListener('visibilitychange',resumeWorkspace)
})
onUnmounted(()=>{
 disconnect();clearInterval(timer)
 window.removeEventListener('resize',closeWideNavigation)
 window.removeEventListener('online',resumeWorkspace)
 window.removeEventListener('offline',resumeWorkspace)
 window.removeEventListener('pageshow',resumeWorkspace)
 window.removeEventListener('focus',resumeWorkspace);window.removeEventListener('beforeunload',beforeUnload)
 window.removeEventListener('keydown',keyboard);document.removeEventListener('visibilitychange',resumeWorkspace)
})
async function connect(){if(await store.login(key.value))key.value=''}
</script>

<template>
  <main v-if="!store.authenticated" class="auth-layout">
    <section class="auth-card">
      <div class="brand-lockup"><img v-if="localLaunch" class="brand-mark" :src="'/compass-mark.svg'" alt=""><span v-else class="brand-mark">⌖</span><strong>牛马罗盘</strong>

      </div>
      <h1>{{ store.checking ? '正在连接工作台' : web?'登录牛马罗盘':'连接本机工作台' }}</h1>
      <p v-if="!store.checking&&localLaunch" class="muted">请重新打开牛马罗盘，或从菜单栏选择「打开工作台」。</p>
      <form v-if="!store.checking&&!localLaunch" class="auth-form" @submit.prevent="connect">
        <label class="ui-field"><span>{{web?'所有者口令':'预览口令'}}</span><input v-model="key" type="password" autocomplete="current-password" required autofocus></label>
        <UiButton type="submit" variant="primary" :disabled="store.busy">{{ store.busy ? '连接中…' : web?'登录':'连接' }}</UiButton>
      </form>
      <p v-if="store.notice" role="status" class="auth-notice">{{ store.notice }}</p>
      <span class="version-label">{{ version }}{{ localLaunch?'':web?' · 网页版':' · 独立测试' }}</span>
    </section>
  </main>
  <div v-else class="classic-shell" :class="{'nav-open':navigationOpen}">
    <button v-if="navigationOpen" type="button" class="classic-scrim" aria-label="关闭导航" @click="toggleNavigation(false)"/>
    <aside class="classic-side" aria-label="工作台导航" @click="closeAfterNavigation">
      <div class="classic-brand"><img v-if="localLaunch" class="brand-mark" :src="'/compass-mark.svg'" alt=""><span v-else class="brand-mark"><WorkspaceIcon name="panels"/></span><strong>牛马罗盘</strong>
        <RouterLink class="classic-profile" :to="{name:'settings'}" aria-label="个人设置" title="个人设置">
          <WorkspaceIcon name="settings"/>
        </RouterLink>
      </div>
      <button class="classic-search" type="button" :disabled="store.editing||store.busy" @click="openSearch"><WorkspaceIcon name="search"/>搜索任务<kbd>⌘ K</kbd></button>
      <nav id="sidebar-navigation" ref="navRef" class="classic-nav" aria-label="功能模块，可上下滚动" tabindex="0">
        <RouterLink class="classic-nav-link" data-nav="home" :to="{name:'home'}"><WorkspaceIcon name="panels"/><span>工作总览</span></RouterLink>
        <details v-for="section in navSections" :key="section" class="classic-module" :open="!preferences.settings.collapsed[section]" :data-current="sectionId===section?'':undefined">
          <summary @click.prevent="preferences.toggle(section)"><span>{{ workspaceNav[section].label }}</span><WorkspaceIcon name="right"/></summary>
          <RouterLink v-for="link in (section==='tasks'?sideLinks:workspaceNav[section].links)" :key="link.id" :to="link.to" custom v-slot="{href,navigate}"><a class="classic-nav-link" :data-nav="link.id" :href="href" :aria-current="sideId===link.id?'page':undefined" @click="navigate"><WorkspaceIcon :name="link.icon"/><span>{{ link.id==='tasks'?'我的任务':link.label }}</span><small v-if="preferences.settings.showCounts&&link.id==='tasks'">{{ navCounts.total }}</small></a></RouterLink>
          <div v-if="section==='tasks'" class="classic-list-section">
            <details class="classic-module" :open="!preferences.settings.listsCollapsed" :data-current="listId||navId==='lists'?'':undefined">
              <summary @click.prevent="preferences.toggleLists()"><span>我的清单</span><WorkspaceIcon name="right"/></summary>
              <RouterLink :to="{name:'lists'}" custom v-slot="{href,navigate}"><a class="classic-nav-link" :href="href" :aria-current="navId==='lists'?'page':undefined" @click="navigate"><WorkspaceIcon name="layers"/><span>清单管理</span></a></RouterLink>
              <RouterLink v-for="list in sidebarLists" :key="list.id" :to="{name:'tasks',query:{list:list.id}}" custom v-slot="{href,navigate}">
                <a class="classic-nav-link classic-list-link" :href="href" :title="list.name" :aria-current="listId===list.id?'page':undefined"
                  :style="{'--list-tint':listTint(list.name,list.color)}" @click="navigate">
                  <WorkspaceEmblem kind="list" :icon="list.icon" :name="list.name"/>
                  <span>{{ list.name }}</span>
                  <small v-if="preferences.settings.showCounts">{{ navCounts.byList.get(list.id)??0 }}</small>
                </a>
              </RouterLink>
              <button v-if="lists.length>8" type="button" class="list-disclosure" :aria-expanded="allLists" @click="allLists=!allLists">
                {{allLists?'收起清单':'展开全部 '+lists.length+' 个清单'}}
              </button>
            </details>
            <RouterLink :to="{name:'lists',query:{create:'1'}}" custom v-slot="{href,navigate}">
              <a class="classic-icon classic-list-new" :href="href" aria-label="新建清单" title="新建清单" @click="navigate"><WorkspaceIcon name="plus"/></a>
            </RouterLink>
          </div>
        </details>
      </nav>
      <div class="classic-side-foot">
        <div class="classic-connection" role="status" :title="connected ? '实时同步' : store.online ? '轮询同步' : '连接中断'">
          <span class="connection-dot" :class="{offline:!store.online&&!connected}"/>
          <span>{{ syncState.offline?'离线编辑':connected || store.online ? (web?'已连接':'本机已连接') : '连接中断' }}</span>
          <span class="version-label" title="当前版本">{{ version }}</span>
        </div>
      </div>
    </aside>
    <main class="classic-main" :data-page="activeName" :inert="navigationOpen">
      <header class="classic-topbar">
        <div class="classic-crumb"><button ref="navigationToggle" class="classic-icon classic-mobile-toggle" aria-label="切换导航" aria-controls="sidebar-navigation" :aria-expanded="navigationOpen" type="button" @click="toggleNavigation(!navigationOpen)"><WorkspaceIcon name="menu"/></button><span class="classic-crumb-icon"><WorkspaceIcon name="panels"/></span><span class="classic-crumb-root">工作台</span><span class="classic-crumb-divider">/</span><strong :title="currentTitle">{{ currentTitle }}</strong></div>
        <div class="classic-top-actions">
          <button v-if="externalCollaboration" type="button" class="classic-icon" aria-label="外部协作" title="外部协作" @click="inviteOpen=true"><WorkspaceIcon name="link"/></button>
          <button v-if="localLaunch&&update.ready" class="update-ready" type="button" @click="update.prompt"
            :aria-label="'v'+update.state?.available+' 更新已就绪'"><WorkspaceIcon name="checkcircle"/><span>v{{update.state?.available}}</span>更新就绪</button>
          <RouterLink class="classic-icon" :to="{name:'operations'}" aria-label="提醒中心" title="提醒与运行"><WorkspaceIcon name="bell"/></RouterLink></div>
      </header>
      <OfflinePanel v-if="web&&(syncState.pending||syncState.offline||syncState.message)" compact/>
      <div v-if="browserData&&!tasks.length&&route.name==='home'" class="web-migrate">
        此浏览器保留了旧工作台数据。<RouterLink :to="{name:'settings',query:{section:'backup'}}">检查并恢复</RouterLink>
      </div>
      <div v-if="store.busy" class="workspace-progress" role="status" aria-label="正在处理"></div>
      <div v-if="noticeVisible" class="classic-notice workspace-notice" :class="{'is-error':store.error}">
        <span role="status" aria-live="polite">{{ store.notice }}</span>
        <button type="button" class="classic-icon" aria-label="关闭提示" @click="noticeVisible=false"><WorkspaceIcon name="close"/></button>
      </div>
      <div class="classic-canvas" :class="{'has-task-tabs':taskTab}" :style="{'--list-tint':currentList&&listTint(currentList.name,currentList.color)}">
        <TaskViewTabs v-if="taskTab" :selected="taskTab"/>
        <WorkspacePage v-if="activeRoute" :route="activeRoute" :key="activeName"/>
      </div>
    </main>
    <UpdateRestart v-if="localLaunch" :disconnect="disconnect" :reconnect="subscribe"/>
    <TaskSearchDialog ref="searchBox"/>
    <TaskDetails ref="details"/>
    <WebCollaboration v-if="externalCollaboration&&inviteOpen" @close="inviteOpen=false"/>
    <dialog ref="settingsDialog" class="classic-dialog is-settings" aria-label="个人设置" @cancel.prevent="closeSettings">
      <SettingsPage v-if="route.name==='settings'" @close="closeSettings"/>
    </dialog>
  </div>
</template>
<style scoped>
.list-disclosure{display:block;margin:3px auto;padding:7px 14px;color:var(--muted);font-size:12px;border:none;border-radius:7px;background:none;cursor:pointer}
.list-disclosure:hover,.list-disclosure:focus-visible{color:var(--focus);background:var(--active)}
</style>

<style scoped>
.web-migrate{padding:10px 16px;color:var(--muted);background:#232330;border-bottom:1px solid var(--line);font-size:13px}
.web-migrate a{color:var(--accent,#b1a4fb)}
</style>
