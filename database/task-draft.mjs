import {draftFields} from './task-contract.mjs';

// Callers own source identity, completion evidence and channel-specific defaults.
export function taskDraft(catalog,draft,{kind='web',projectName,notes=draft.notes??''}={}){
  const {title,projectId,listId}=draft;
  const fields={};
  for(const key of draftFields)if(Object.hasOwn(draft,key))fields[key]=draft[key];
  // Omitted project allows automatic matching. Explicit null records a manual choice.
  const assignment=catalog.matchAssignment({kind,title,notes,projectId,listId,projectName});
  return {...fields,notes,...assignment,manualProjectChoice:projectId===null,actor:'web'};
}
