import { onBeforeUnmount, shallowRef } from 'vue'
import { channelApi, type ChannelConnections } from '../api/channel-commands'

// In-flight reads are local to this view. Never let an older response restore a revoked connection.
export function useChannelConnections() {
  const connections = shallowRef<ChannelConnections | null>(null)
  let epoch = 0
  async function loadChannels() {
    const ticket = ++epoch
    const result = await channelApi.read().catch(() => null)
    if (ticket === epoch) connections.value = result
  }
  onBeforeUnmount(() => { epoch++ })
  return { connections, loadChannels }
}
