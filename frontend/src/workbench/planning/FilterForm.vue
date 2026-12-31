<script setup lang="ts">
import { ref } from 'vue'
import type { FilterFields, FilterFormModel } from './filter-model'
import UiSelect from '../../components/UiSelect.vue'
import UiSchedulePicker from '../../components/UiSchedulePicker.vue'
const props=defineProps<{model:FilterFormModel;busy?:boolean}>()
const emit=defineEmits<{save:[fields:FilterFields];remove:[];cancel:[]}>()
const fields=ref({...props.model.rule})
function save(event:SubmitEvent){
  event.preventDefault()
  if(!props.busy)emit('save',{...fields.value})
}
</script>
<template>
  <form id="custom-filter-form" @submit="save">
    <div class="fields form-grid">
      <label class="ui-field field full"><span>筛选器名称</span><input name="name" required maxlength="40" v-model="fields.name" :disabled="busy"></label>
      <label class="ui-field field"><span>关键词</span><input name="query" maxlength="100" v-model="fields.query" :disabled="busy"></label>
      <label class="ui-field field"><span>标签（精确匹配）</span><input name="tag" maxlength="100" v-model="fields.tag" :disabled="busy"></label>
      <template v-for="field in model.selects" :key="field.name">
        <UiSelect :label="field.label" :options="field.options.map(([value,label])=>({value,label}))" v-model="fields[field.name]" :disabled="busy" />
      </template>
      <div class="fields full form-grid" id="custom-filter-dates" :hidden="fields.dateMode!=='range'">
        <UiSchedulePicker kind="date" label="区间起始日" min="1900-01-01" max="9999-12-31" v-model="fields.from" :disabled="busy"/>
        <UiSchedulePicker kind="date" label="区间结束日" min="1900-01-01" max="9999-12-31" v-model="fields.to" :disabled="busy"/>
      </div>
      <label class="toggle-field"><input type="checkbox" name="milestone" v-model="fields.milestone" :disabled="busy">仅交付节点</label>
      <label class="toggle-field"><input type="checkbox" name="attachment" v-model="fields.attachment" :disabled="busy">仅带附件</label>
    </div>
    <div class="modal-foot form-footer">
      <button v-if="model.editing" type="button" class="secondary danger ui-button ui-button--danger" id="delete-custom-filter" :disabled="busy" @click="emit('remove')">删除</button>
      <button type="button" class="secondary ui-button" :disabled="busy" @click="emit('cancel')">取消</button>
      <button class="primary ui-button ui-button--primary" :disabled="busy">保存筛选器</button>
    </div>
  </form>
</template>
