import { onMounted, onUnmounted, ref } from 'vue'
import { useWorkspace } from '../stores/workspace'

// The page owns draft conversion, validation and any separate authorization step.
export function useSettingsForm<T>(read: () => Promise<T>, apply: (value: T) => void, readError: string) {
  const store = useWorkspace()
  const loading = ref(false), feedback = ref(''), failed = ref(false)
  let mounted = true
  const alive = () => mounted
  function notify(text = '', error = false) {
    if (!mounted) return
    feedback.value = text
    failed.value = error
  }
  function reset(value?: T | null) {
    if (mounted && value != null) apply(value)
    notify()
  }
  async function load() {
    if (!mounted || loading.value || store.busy) return
    loading.value = true
    notify()
    try { reset(await read()) }
    catch (cause) { notify(cause instanceof Error ? cause.message : readError, true) }
    finally { loading.value = false }
  }
  async function persist(save: () => Promise<T>, message: string, success: string, failure = '') {
    notify()
    const ok = await store.write(save, message, reset)
    notify(ok ? success : store.notice || failure, !ok)
  }
  onMounted(load)
  onUnmounted(() => { mounted = false })
  return { loading, feedback, failed, load, reset, persist, alive, notify }
}
