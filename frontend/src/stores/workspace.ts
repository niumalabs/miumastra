import {loadWorkspace,rememberDisplayed,syncState} from '../api/offline'
import { defineStore } from 'pinia'
import { ref } from 'vue'
import { api, ApiError } from '../api/client'
import type { AttachmentDraft } from '../api/attachment-commands'
import type { ReportKind, Workspace, Task, TaskInput } from '../api/types'

import { beijing } from '../composables/task-focus'
import { today } from '../composables/dates'
export { today }
export {statusLabels} from '../../../database/task-contract.mjs'

export const useWorkspace = defineStore('workspace', () => {
  const data = ref<Workspace | null>(null)
  const authenticated = ref(false)
  const generation = ref(0)
  const online = ref(false)
  const checking = ref(true)
  const busy = ref(false)
  const editing = ref(false)
  const notice = ref('')
  const noticeVersion = ref(0)
  const error = ref(false)
  const kind = ref<ReportKind>('daily')
  const day = ref(today())
  const minute = ref(beijing())
  let sequence = 0

  function tell(message: string, isError = false) {
    notice.value = message
    error.value = isError
    noticeVersion.value++
  }

  function handleError(cause: unknown) {
    if (cause instanceof ApiError && cause.status === 401) {
      authenticated.value = false
      data.value = null
      editing.value = false
      const web=typeof document!=='undefined'&&document.body.dataset.niumaWeb==='true'
      tell(web?(busy.value?'所有者口令有误，请重新输入。':''):'请连接本机工作台。', true)
    } else if (cause instanceof ApiError && cause.status === 409) {
      tell('数据已被其他操作更新。保留当前输入，取消后重新加载最新内容。', true)
    } else {
      tell(cause instanceof Error ? cause.message : '本机服务暂时不可用', true)
    }
  }

  function interactionActive() {
    return editing.value || busy.value || document.hidden ||
      document.activeElement?.matches('input, textarea, select')
  }

  async function refresh(force = false, silent = false) {
    if (!force && interactionActive()) return false
    const ticket = ++sequence
    try {
      const next = await loadWorkspace(()=>api.workspace(kind.value, day.value))
      if (ticket !== sequence || (!force && interactionActive())) return false
      rememberDisplayed(next)
      data.value = next
      generation.value++
      online.value=!syncState.offline
      authenticated.value = true
      if (!silent) tell('已更新工作台。')
      return true
    } catch (cause) {
      if(ticket===sequence) online.value=false
      if (ticket === sequence && (!silent || !data.value || cause instanceof ApiError && cause.status === 401)) {
        handleError(cause)
      }
      return false
    } finally {
      if (ticket === sequence) checking.value = false
    }
  }

  async function login(key: string) {
    if (busy.value) return false
    busy.value = true
    sequence++
    try {
      await api.login(key)
      return await refresh(true)
    } catch (cause) {
      handleError(cause)
      return false
    } finally {
      busy.value = false
    }
  }

  async function write<T>(operation: () => Promise<T>, message: string, onSaved?: (result: T) => void) {
    if (busy.value) return false
    busy.value = true
    sequence++
    try {
      const result = await operation()
      onSaved?.(result)
      editing.value = false
      const loaded = await refresh(true, true)
      if (loaded) tell(syncState.pending?'修改已保存在本设备，待同步 '+syncState.pending+' 项。':message)
      else if (authenticated.value) tell(message + ' 刷新失败，请手动刷新。', true)
      return true
    } catch (cause) {
      handleError(cause)
      return false
    } finally {
      busy.value = false
    }
  }

  function saveTask(task: Task | undefined, input: TaskInput, attachments?: AttachmentDraft, onSaved?: () => void) {
    return task
      ? write(() => api.updateTask(task, input, attachments), '任务已保存。', onSaved)
      : write(() => api.createTask(input, attachments), '任务已创建。', onSaved)
  }

  async function setPeriod(nextKind: ReportKind, nextDay: string) {
    if (editing.value || busy.value) return false
    const previousKind = kind.value
    const previousDay = day.value
    kind.value = nextKind
    day.value = nextDay
    busy.value = true
    try {
      if (await refresh(true, true)) return true
      kind.value = previousKind
      day.value = previousDay
      return false
    } finally {
      busy.value = false
    }
  }

  function requestRefresh() {
    if (editing.value || busy.value) {
      tell('请先保存或取消当前编辑。', true)
      return
    }
    void refresh(true)
  }

  return { data, minute, generation, online, authenticated, checking, busy, editing, notice, noticeVersion, error, kind, day,
    tell, refresh, login, write, saveTask, setPeriod, requestRefresh }
})
