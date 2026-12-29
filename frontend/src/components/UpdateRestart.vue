<script setup lang="ts">
import {ref,watch} from 'vue'
import {useOnlineUpdate} from '../stores/online-update'
import {useWorkspace} from '../stores/workspace'
import ReleaseNotes from './ReleaseNotes.vue'
import UiButton from './UiButton.vue'
import Icon from './WorkspaceIcon.vue'
const props=defineProps<{disconnect:()=>void;reconnect:()=>void}>()
const update=useOnlineUpdate(),workspace=useWorkspace()
const dialog=ref<HTMLDialogElement>()
watch(()=>update.confirming,show=>{
  if(show)dialog.value?.showModal()
  else dialog.value?.close()
})
function close(){if(!update.restarting)update.confirming=false}
</script>
<template>
  <dialog ref="dialog" class="restart-dialog" aria-labelledby="restart-title" aria-describedby="restart-detail" @cancel.prevent="close">
    <div class="heading">
      <img :src="'/compass-mark.svg'" alt="" width="42" height="42">
      <div>
        <h2 id="restart-title">{{update.restarting?'正在重启牛马罗盘…':update.ready?'更新已就绪':'更新状态已变化'}}</h2>
        <div v-if="update.ready" class="versions">
          <span>v{{update.state?.version}}</span><Icon name="right"/><strong>v{{update.state?.available}}</strong>
        </div>
      </div>
    </div>
    <ReleaseNotes v-if="update.ready&&!update.restarting&&update.state?.notes?.length" :items="update.state.notes"/>
    <p id="restart-detail" :role="update.problem?'alert':'status'">
      <template v-if="update.restarting">正在切换版本，完成后本页会自动刷新。</template>
      <template v-else-if="update.problem">{{update.problem}}</template>
      <template v-else-if="!update.ready">请重新检查更新。</template>
      <template v-else-if="workspace.busy||workspace.editing">请先保存工作，等待当前操作完成。</template>
      <template v-else-if="update.state?.restartable">请先保存工作，重启后本页自动刷新。</template>
      <template v-else>保存工作并退出罗盘，下次打开时会自动安装。</template>
    </p>
    <footer v-if="!update.restarting">
      <UiButton autofocus @click="close">{{update.ready&&update.state?.restartable?'稍后':'知道了'}}</UiButton>
      <UiButton v-if="update.ready&&update.state?.restartable" variant="primary" :disabled="workspace.editing||workspace.busy"
        @click="update.restart(props.disconnect,props.reconnect)">重启并更新</UiButton>
    </footer>
  </dialog>
</template>
<style scoped>
.restart-dialog{margin:auto;width:min(448px,calc(100vw - 32px));padding:22px;border:1px solid var(--line-strong);border-radius:16px;background:var(--panel);color:var(--text);box-shadow:0 18px 64px #0006}
.restart-dialog .release-notes{margin-top:18px}
.restart-dialog::backdrop{background:#08081299}
.heading,.versions,footer{display:flex;align-items:center;gap:12px}
.heading img{border-radius:23%;box-shadow:0 0 0 1px #ffffff18}
h2{margin:0;font-size:17px}
.versions{gap:6px;margin-top:4px;font-size:13px;font-variant-numeric:tabular-nums;color:var(--muted)}
.versions strong{color:var(--green);font-weight:600}
.versions svg{width:13px;height:13px}
p{margin:16px 0 0;color:var(--muted);font-size:13px;line-height:1.7}
p[role=alert]{color:var(--amber)}
footer{margin-top:20px;justify-content:flex-end;gap:8px;flex-wrap:wrap}
@media(max-width:390px){.restart-dialog{padding:18px}.heading{gap:10px}}
</style>
