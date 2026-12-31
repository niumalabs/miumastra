import { computed, onBeforeUnmount, ref, shallowRef, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import type { Page } from '../api/types'
import { useWorkspace } from '../stores/workspace'

export function useIntakePage<Row extends {id:string}, Detail, Result extends Page<Row>>(
  list:()=>Promise<Result>, get:(id:string)=>Promise<Detail>,
) {
  const route=useRoute(),router=useRouter(),store=useWorkspace()
  const result=shallowRef<Result|null>(null),detail=shallowRef<Detail|null>(null)
  const selected=ref(''),loading=ref(false),error=ref('')
  const mobileDetail=computed(()=>Boolean(selected.value)&&queryString(route.query.id)===selected.value&&!error.value)
  const q=ref(queryString(route.query.q)),month=ref(queryString(route.query.month))
  watch(()=>route.query,query=>{q.value=queryString(query.q);month.value=queryString(query.month)})
  let sequence=0,loadedGeneration=-1,loadedPage=''
  async function read(reusePage:boolean) {
    const ticket=++sequence
    if(store.editing||store.busy){
      loadedGeneration=-1
      loading.value=false
      return
    }
    const {id:focus,...filters}=route.query
    const requested=typeof focus==='string'?focus:''
    const key=JSON.stringify([route.path,filters])
    // Only skip listing for a selection inside the same, already loaded page.
    // Deep links may require the server to locate a different page by ID.
    const previous:Result|null=result.value
    const samePage=reusePage&&loadedGeneration===store.generation&&loadedPage===key&&previous?.items.some(row=>row.id===requested)
    if(samePage&&selected.value===requested&&detail.value){
      loading.value=false
      return
    }
    if(!samePage)loadedGeneration=-1
    if(loadedPage!==key){
      result.value=null
      detail.value=null
      selected.value=''
    }
    loading.value=true;error.value=''
    try {
      const next:Result=samePage&&previous?previous:await list()
      if(ticket!==sequence||store.editing||store.busy) return
      const id=next.items.some(row=>row.id===requested)?requested:next.items[0]?.id??''
      result.value=next
      loadedPage=key
      loadedGeneration=store.generation
      if(selected.value!==id)detail.value=null
      selected.value=id
      const nextDetail=id?await get(id):null
      if(ticket!==sequence||store.editing||store.busy) return
      detail.value=nextDetail
    } catch(cause) {
      if(ticket===sequence) {error.value=cause instanceof Error?cause.message:'数据加载失败';detail.value=null}
    } finally {
      if(ticket===sequence) loading.value=false
    }
  }
  const load=()=>read(false)
  function change(query:Record<string,string|undefined>) {
    if(store.editing||store.busy) return
    void router.replace({query:{...route.query,...query}})
  }
  watch([()=>route.fullPath,()=>store.generation,()=>store.busy,()=>store.editing],()=>void read(true),{immediate:true})
  onBeforeUnmount(()=>{sequence++})
  return {result,detail,selected,loading,error,load,change,q,month,mobileDetail}
}
export const queryString=(value:unknown,fallback='')=>typeof value==='string'?value:fallback
