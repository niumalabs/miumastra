import type { EmblemKind } from '../WorkspaceEmblem.vue'
import type { Section } from '../sales/model'

// Today and the project overview have dedicated panoramic covers.
export type SceneName = Exclude<EmblemKind,'today'> | Exclude<Section,'overview'>
  | 'upcoming' | 'week' | 'timeline' | 'weekly' | 'history' | 'project-review'

export interface SceneProps {
  scene: SceneName
  prefix: string
}
