<script setup lang="ts">
import {computed,reactive,ref} from 'vue'
import {edit,field,errorMessage,options,type Desk,type Row} from '../../api/fieldwork'
import UiField from '../UiField.vue'
import UiSchedulePicker from '../UiSchedulePicker.vue'
import UiSelect from '../UiSelect.vue'
import SalesDialog from '../sales/SalesDialog.vue'
const labels={client:'客户',deal:'项目跟进',role:'岗位',channel:'渠道',card:'知识卡'}
const props=defineProps<{kind:keyof typeof labels;desk?:Pick<Desk,'clients'>;item?:Row;projectId?:string;projectName?:string;content?:string}>()
const emit=defineEmits<{saved:[row:Row];cancel:[]}>()
const busy=ref(false),error=ref('')
const d=reactive({name:props.kind==='deal'?props.projectName||'':'',contacts:'',industry:'',decisions:'',clientId:'',projectId:props.projectId||'',amount:'',stage:'线索',next:'',due:'',competitors:'',mode:'manual',agent:'',instruction:'',title:'',category:'方案',body:props.content||'',tags:'',expiry:'',...props.item,reviewed:false})
const original=JSON.stringify(d)
const customers=computed(()=>[{label:'新建客户',value:''},...(props.desk?.clients||[]).map(c=>({label:c.name,value:c.id}))])
const stages=['线索','需求确认','方案交流','技术验证','投标','商务','成交','暂停','失单'].map(value=>({value,label:value}))
const modes=options({manual:'手动交接',mcp:'MCP 客户端'})
const categories=['方案','案例','投标','验证','行业','其他'].map(value=>({value,label:value}))
async function save(){
  if(busy.value)return
  busy.value=true;error.value=''
  try{
    if(props.kind==='deal'){
      emit('saved',await field<Row>('follow',{data:d,name:d.name,id:props.item?.id,expectedVersion:props.item?.version,requestId:crypto.randomUUID()}))
      return
    }
    emit('saved',await edit(props.kind,{...d,agent:d.mode==='mcp'?d.agent:''},props.item))}
  catch(e){error.value=errorMessage(e)}
  finally{busy.value=false}
}
</script>
<template>
  <SalesDialog :title="(item?'编辑':'新建')+labels[kind]" primary="保存" @save="save" @cancel="emit('cancel')" :busy="busy" :error="error" :dirty="original!==JSON.stringify(d)" :disabled="kind==='card'&&!d.reviewed">
    <div class="fw-form">
      <UiField v-if="kind!=='deal'&&kind!=='card'" :label="labels[kind]+'名称 *'"><input data-focus v-model="d.name" maxlength="80" required></UiField>
      <template v-if="kind==='client'">
        <UiField label="所属行业"><input v-model="d.industry" maxlength="120"></UiField>
        <UiField label="联系人与分工"><textarea v-model="d.contacts" rows="3" maxlength="2000" placeholder="每行记录一位关键人、职责和联系方式"/></UiField>
        <UiField label="决策链"><textarea v-model="d.decisions" rows="3" maxlength="2000" placeholder="技术评审、采购、决策人与影响因素"/></UiField>
      </template>
      <template v-if="kind==='deal'">
        <UiSelect label="关联客户" v-model="d.clientId" :options="customers"/>
        <UiField v-if="!d.clientId" label="客户名称"><input data-focus v-model="d.name" required maxlength="80"></UiField>
        <UiSelect label="项目阶段" v-model="d.stage" :options="stages"/>
        <UiField label="下一步"><input maxlength="1000" v-model="d.next"></UiField>
        <UiSchedulePicker kind="date" label="下次跟进" v-model="d.due"/>
      </template>
      <template v-if="kind==='channel'">
        <UiSelect label="交接方式" :options="modes" v-model="d.mode"/>
        <template v-if="d.mode==='mcp'">
          <UiField label="MCP 客户端标识 *"><input required v-model="d.agent" placeholder="与 Agent 接入的标识相同" maxlength="40"></UiField>
          <small>客户端需在个人设置的 Agent 接入单独授权。请勿填写密钥。</small>
        </template>
      </template>
      <UiField v-if="kind==='role'" label="岗位职责 *"><textarea required rows="5" v-model="d.instruction" maxlength="1200"/></UiField>
      <template v-if="kind==='card'">
        <UiField label="标题 *"><input data-focus v-model="d.title" required maxlength="160"></UiField>
        <UiSelect label="类别" v-model="d.category" :options="categories"/>
        <UiField label="关键词"><input v-model="d.tags" maxlength="180"></UiField>
        <UiField label="可复用内容 *"><textarea required v-model="d.body" rows="6" maxlength="6000"/></UiField>
        <UiSchedulePicker kind="date" label="有效期至" v-model="d.expiry"/>
        <label><input type="checkbox" v-model="d.reviewed"> 已移除客户名称、联系人、凭证和敏感业务信息</label>
      </template>
    </div>
  </SalesDialog>
</template>
<style scoped>
.fw-form{display:grid;gap:13px;font-size:13px}.fw-form small{color:var(--muted);font-size:12px}
</style>
