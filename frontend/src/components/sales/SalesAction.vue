<script setup lang="ts">
import {computed,ref,watch} from 'vue'
import {salesApi,revision,cleanRef,type Reference,type SalesItem} from '../../api/sales'
import {useWorkspace,today} from '../../stores/workspace'
import {actions,available,errorText,copy} from './model'
import UiField from '../UiField.vue'
import UiSchedulePicker from '../UiSchedulePicker.vue'
import UiSelect from '../UiSelect.vue'
import UiButton from '../UiButton.vue'
import SalesDialog from './SalesDialog.vue'
import {dispatchExisting,localOrder} from '../fieldwork/execution'
import {useConfirm} from '../use-confirm'
import SourcePicker from './SourcePicker.vue'

const props=defineProps<{item:SalesItem;action:string;reply?:Reference}>()
const emit=defineEmits<{cancel:[];saved:[r:SalesItem]}>()
const store=useWorkspace(),r=props.item,d=r.data
const share=props.action==='share',receipt=props.action==='reply'
const allowed=available(r).filter(a=>['accept','decline','reschedule','submit'].includes(a))
const action=ref(receipt?allowed[0]:props.action)
const note=ref(props.reply?.quote||''),due=ref(''),busy=ref(false),error=ref(''),copied=ref('')
const refs=ref<Reference[]>(props.reply?[{...props.reply}]:[])
const include=ref<number[]>([]),verified=ref(false)
const canReply=r.kind==='assignment'&&d.target==='person'
const isStale=r.taskLost||r.refs.some(x=>x.stale)
const usesReceipt=computed(()=>['accept','decline','reschedule','submit','confirm','deliver'].includes(action.value)&&(canReply||r.kind==='promise'))
const personal=computed(()=>canReply&&usesReceipt.value)
const needed=computed(()=>!['archive','restore','accept'].includes(action.value))
const title=computed(()=>share?'协作单预览':receipt?'核对协作回执':actions[action.value])
const label=computed(()=>({align:'核对新依据，说明为何维持当前承诺',deliver:'交付内容、版本和发送依据',confirm:'客户认可的原文或验收依据',submit:'交回的成果、出处和待核实项',
  test:'验证批次与实测结论',approve:'核对依据与采纳意见',pass:'通过依据与确认人',fail:'未通过原因与后续动作',return:'需要补充或重做的内容',
  handover:'接手人的确认依据',review:'复核意见和证据',archive:'归档说明',restore:'恢复说明'} as Record<string,string>)[action.value]||'说明或回执原文')
const slip=computed(()=>[
  '【协作 '+r.code+'】'+r.title,
  d.target==='agent'?'数字员工 '+[d.role,d.channel||d.owner].filter(Boolean).join(' · '):'接手人 '+d.owner,
  '交付期限 '+d.due,'交付要求 '+d.output,d.instruction&&(d.target==='agent'?'说明与边界 ':'补充说明 ')+d.instruction,r.review&&'补充要求 '+r.review,
  d.handoff&&'上游成果摘录 '+d.handoff,
  ...r.refs.filter((x,i)=>!x.stale&&include.value.includes(i)).map((x,i)=>'摘录 '+(i+1)+'\n'+x.quote),
  '请在回复中保留 '+r.code+'，说明已接、改期、婉拒或提交成果。'
].filter(Boolean).join('\n\n'))
watch(slip,()=>{copied.value=''})
watch(refs,list=>{if(list[0])note.value=list[0].quote;verified.value=false})
watch([note,due,action],()=>{verified.value=false;error.value=''})
const confirm=useConfirm()
const redo=action.value==='return'&&localOrder(r)
const requestId=crypto.randomUUID()
async function save(){
  if(busy.value||share)return
  if(needed.value&&!note.value.trim()){error.value='请填写'+label.value;return}
  if(action.value==='reschedule'&&!due.value){error.value='请选择新日期。';return}
  if(personal.value&&!verified.value){error.value='请核对原单、接手人与回执。';return}
  busy.value=true;error.value=''
  try{
    if(personal.value){
      const original=[note.value,refs.value[0]?.quote].filter(Boolean).join('\n')
      if(/LP-[a-f0-9]{12}/i.test(original)){
        const linked=await salesApi.match(r.projectId,original)
        if(linked.id!==r.id||linked.version!==r.version)throw Error('回执编号与当前协作单或版本不一致。')
      }else if(receipt)throw Error('请保留回执中的协作编号。')
    }
    const write={...revision(r),requestId,action:action.value,basisVersion:action.value==='align'?r.basis?.version:undefined,note:note.value,due:due.value,
      receipt:usesReceipt.value&&refs.value[0]?cleanRef(refs.value[0]):undefined,taskRevision:store.data?.tasks.find(t=>t.id===r.taskId)?.revision}
    const result=redo?await dispatchExisting(r,confirm,write):await salesApi.write(write)
    if(!result)return
    store.tell('deferred' in result&&result.deferred?'已保存退回意见，等待手动开始重做。':redo?'已退回，数字员工将按补充要求重做。':actions[action.value]+'已记录。')
    emit('saved',result.record)
    void store.refresh(true,true)
  }catch(e){error.value=errorText(e)}
  finally{busy.value=false}
}
</script>
<template>
  <SalesDialog :title="title" :subtitle="r.title" :busy="busy" :error="error" :primary="share?undefined:receipt?'更新原单':redo?'退回并重做':actions[action]"
    :dirty="!share&&(note!== (reply?.quote||'')||!!due)" @save="save" @cancel="emit('cancel')">
    <div class="action-body">
      <template v-if="share">
        <p>只复制预览中的内容。客户档案、内部备注和未选中的材料会保留在本机。</p>
        <label v-for="(ref,i) in r.refs" :key="ref.kind+ref.id+String(ref.position)" class="share-choice">
          <input type="checkbox" :value="i" v-model="include" :disabled="ref.stale">{{ref.stale?'来源失效，无法分享':ref.quote}}
        </label>
        <textarea aria-label="协作单正文" :value="slip" rows="11" readonly @focus="($event.target as HTMLTextAreaElement).select()"/>
      </template>
      <template v-else>
        <p v-if="r.kind==='assignment'">{{r.code}} · {{d.role||d.owner}} · {{d.due}} 前<br>{{d.output}}</p>
        <p v-if="r.delivery&&['approve','return','confirm'].includes(action)" class="evidence">{{r.delivery}}</p>
        <p v-if="action==='test'||action==='pass'||action==='fail'" class="evidence">目标 {{d.target}}　实测 {{d.actual||'未记录'}}<br>证据 {{d.evidence||'未提供'}}</p>
        <p v-if="action==='align'" class="evidence">更新后的依据 · {{r.basis?.title}}<br>继续履行当前承诺，保留原交付日期和状态。需要调整时请取消并编辑或改期。</p>
        <p v-if="action==='archive'">归档后从当前跟进和简报中隐藏。可在本项目的归档记录中恢复。</p>
        <p v-if="isStale" class="warning">原任务或引用已变化，请核对后再确认结果。</p>
        <UiSelect v-if="receipt" v-model="action" label="回执内容" :options="allowed.map(value=>({value,label:actions[value]}))"/>
        <template v-if="action==='reschedule'">
          <UiSchedulePicker kind="date" v-model="due" :min="today()" label="新的交付日期" :clearable="false"/>
          <p v-if="r.linkedPromise&&due>=r.linkedPromise.due" class="warning">将影响「{{r.linkedPromise.title}}」的 {{r.linkedPromise.due}} 承诺，请另行确认。</p>
        </template>
        <UiField :label="label+(needed?'':'（选填）')"><textarea v-model="note" rows="5" :required="needed" maxlength="6000" data-focus/></UiField>
        <SourcePicker v-if="usesReceipt" v-model="refs" :project-id="r.projectId" receipt/>
        <label v-if="personal" class="share-choice"><input v-model="verified" type="checkbox">已核实原单与 {{d.owner}} 的回复，编号仅用于定位。</label>
      </template>
    </div>
    <template v-if="share" #footer><span role="status">{{copied||'复制后由你粘贴到选定的协作渠道。'}}</span>
      <UiButton variant="primary" @click="async()=>copied=await copy(slip)">复制协作单</UiButton>
    </template>
  </SalesDialog>
</template>
<style scoped>
.action-body{display:grid;gap:14px;overflow-wrap:anywhere;font-size:13px;line-height:1.65}
.action-body p{color:var(--muted);margin:0;white-space:pre-wrap}
.action-body .warning{color:var(--amber)}
.action-body .evidence{padding:10px 14px;max-height:180px;overflow:auto;border-left:2px solid var(--accent);color:var(--text);background:var(--control-bg)}
.share-choice{display:flex;align-items:flex-start;gap:9px;line-height:1.6;cursor:pointer}
.share-choice input{flex:none;margin-top:3px}
</style>
