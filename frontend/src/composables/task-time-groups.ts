import { shiftDay, shortDay } from './dates.ts'
import type { ListTask, TaskGroup } from '../workbench/core/task-list-model.ts'

type Scheduled = ListTask & {startDate?:string|null; snoozeUntil?:string|null}

// Split only the sorted open bucket. Overdue tasks take precedence over snoozes.
export function timeGroups<T extends Scheduled>(groups:TaskGroup<T>[], now:string, singleDay=false) {
  const day=now.slice(0,10), tomorrow=shiftDay(day,1), end=shiftDay(day,6)
  const near=shortDay(shiftDay(day,2),day)+' – '+shortDay(end,day)
  const titles=[
    ['today','今天'],['tomorrow','明天'],['near','后天起 · '+near],['later','更晚'],
    ['started','已开始 · 无截止日期'],['undated','未安排日期'],['snoozed','稍后处理']
  ]
  const buckets=new Map(titles.map(([key])=>[key,[] as T[]]))
  function when(t:T) {
    if(t.snoozeUntil && t.snoozeUntil>now)return 'snoozed'
    if(t.snoozeUntil?.slice(0,10)===day)return 'today'
    const begin=t.startDate||t.date
    if(!begin)return 'undated'
    if(begin<day&&!t.date)return 'started'
    if(begin<=day)return 'today'
    if(begin===tomorrow)return 'tomorrow'
    return begin<=end?'near':'later'
  }
  const result:[string,string,T[]][]=[]
  for(const [key,title,rows] of groups){
    if(key==='open'&&!singleDay){
      for(const t of rows)buckets.get(when(t))!.push(t)
      for(const [id,label] of titles){
        const items=buckets.get(id)!
        if(items.length)result.push([id,label,items])
      }
    }else if(rows.length){
      result.push([key,title,key==='done'?[...rows].sort((a,b)=>(b.completedDate||'').localeCompare(a.completedDate||'')):rows])
    }
  }
  return result
}
