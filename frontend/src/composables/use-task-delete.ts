import { api } from '../api/client'
import type { Task } from '../api/types'
import { useConfirm } from '../components/use-confirm'
import { useWorkspace } from '../stores/workspace'

export function useTaskDelete() {
  const store = useWorkspace()
  const confirm = useConfirm()
  return async (task: Task, dirty = false, onDeleted?: () => void) => {
    if (store.busy) return
    const warning = dirty ? '未保存的修改将丢失。' : ''
    const recovery = '可在「全部任务 → 已删除」中恢复。'
    if (!await confirm('确定删除 #'+task.number+'「'+task.title+'」？'+warning+recovery, '删除任务')) return
    await store.write(() => api.transition(task, 'delete'), '任务已删除，'+recovery, onDeleted)
  }
}
