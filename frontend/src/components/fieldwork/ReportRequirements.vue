<script setup lang="ts">
import {computed,ref} from 'vue'
import {field,errorMessage,type ReportRules} from '../../api/fieldwork'
import {notificationPlanApi} from '../../api/notification-commands'
import {useWorkspace} from '../../stores/workspace'
import {useConfirm} from '../use-confirm'
import SalesDialog from '../sales/SalesDialog.vue'
import UiButton from '../UiButton.vue'
const props=defineProps<{label:string;source:ReportRules|{period:'day'|'week';template:string;revision:number;authorized:boolean}}>()
const emit=defineEmits<{close:[];saved:[rules?:ReportRules]}>()
const store=useWorkspace(),confirm=useConfirm()
const source=props.source
const layout='tokens' in source?source:null
const text=ref(source.template),input=ref<HTMLTextAreaElement>(),error=ref(''),busy=ref(false)
const limit=layout?2000:4000
const dirty=computed(()=>text.value.trim()!==source.template.trim())
function insert(key:string){
  const box=input.value
  if(!box||!layout)return
  const token='{'+key+'}',index=text.value.indexOf(token)
  box.focus()
  if(index>=0){box.setSelectionRange(index,index+token.length);return}
  const prefix=box.selectionStart&&!text.value.slice(0,box.selectionStart).endsWith('\n')?'\n':''
  box.setRangeText(prefix+token,box.selectionStart,box.selectionEnd,'end')
  text.value=box.value
}
async function save(){
  if(!dirty.value||!text.value.trim()||text.value.length>limit||busy.value)return
  busy.value=true
  error.value=''
  try{
    if('tokens' in source){
      const saved=await field<ReportRules>('saveReportRules',{audience:source.audience,template:text.value,expectedVersion:source.version})
      emit('saved',saved)
      store.tell('已保存，下次生成「'+props.label+'」时生效')
    }else{
      if(source.authorized&&!await confirm('修改模板会撤销当前日报和周报的自动发送授权。保存后需到「自动报告」重新授权。继续保存？','保存并撤销授权'))return
      await notificationPlanApi.saveTemplate(source.period,text.value,source.revision)
      emit('saved')
      store.tell(source.authorized?'模板已保存，请在「自动报告」重新授权发送':'要求已保存，下次生成时生效')
    }
  }catch(e){error.value=errorMessage(e)}
  finally{busy.value=false}
}
</script>
<template>
  <SalesDialog title="编辑要求" :subtitle="label+(layout?' · 所有报告周期共用':' · 日常草稿与自动报告共用')" primary="保存要求"
    :busy="busy" :dirty="dirty" :error="error" :disabled="!dirty||!text.trim()||text.length>limit" @save="save" @cancel="emit('close')">
    <div class="rule-form">
      <template v-if="layout">
        <div class="rule-line"><strong>插入栏目</strong><UiButton :disabled="busy||text===layout.defaultTemplate" @click="text=layout.defaultTemplate">恢复默认</UiButton></div>
        <div class="tokens">
          <button type="button" v-for="key in layout.tokens" :key="key" :disabled="busy" @click="insert(key)"
            :title="text.includes('{'+key+'}')?'定位栏目':'插入栏目'">{{text.includes('{'+key+'}')?'✓':'＋'}} {{key}}</button>
        </div>
        <p>可调整标题、顺序和固定文字。生成时用记录替换花括号中的栏目，其他文字原样保留。</p>
        <p v-if="layout.audience==='client'">仅填入所选项目已验收的事项。</p>
      </template>
      <p v-else>每个栏目单独一行，用「一、工作进展」或「## 工作进展」作为标题，可在下方补充写作要求。</p>
      <label class="ui-field">汇报要求
        <textarea ref="input" v-model="text" data-focus rows="11" :maxlength="limit" :disabled="busy" @input="error=''"/>
      </label>
      <p v-if="'authorized' in source&&source.authorized" class="warning">保存后，自动日报和周报均需重新授权发送。</p>
    </div>
    <template #footer><span>{{text.length}} / {{limit}} 字 · 已生成的正文保持不变</span></template>
  </SalesDialog>
</template>
<style scoped>
.rule-form{display:grid;gap:11px;min-width:0;font-size:14px}
.rule-line,.tokens{display:flex;align-items:center;flex-wrap:wrap;gap:7px}
.rule-line{justify-content:space-between}
.rule-form p{font-size:13px;color:var(--muted);line-height:1.7;margin:0}
.rule-form .warning{color:var(--amber)}
.rule-form textarea{width:100%;min-height:145px;max-height:42dvh;line-height:1.7;resize:vertical;font-weight:400}
.tokens button,.rule-line button{font-size:12px;font-weight:600;min-height:31px;padding:5px 10px;cursor:pointer;border-radius:8px}
.tokens button{border:1px solid var(--line);background:var(--surface);color:var(--accent)}
.tokens button:is(:hover,:focus-visible){border-color:var(--accent);background:color-mix(in srgb,var(--accent) 12%,var(--surface))}
</style>
