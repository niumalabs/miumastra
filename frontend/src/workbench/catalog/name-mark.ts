import { listColors } from './list-colors.ts'

// Display only. These symbols have no role in assigning tasks or classifying messages.
export const catalogIcons = {
  briefcase:'公文包', bid:'投标', flask:'实验', report:'报告', meeting:'会议', book:'书籍',
  idea:'灵感', calendar:'日历', home:'家庭', person:'个人', code:'代码', network:'网络',
  plane:'飞机', power:'能源', factory:'工厂', parcel:'包裹', chip:'芯片',
} as const
export type CatalogIcon = keyof typeof catalogIcons

const projects = [
  [/物联网|通信|电信|联通|\bIoT\b/iu, 'network'],
  [/航空|机场|\bairlines?\b/iu, 'plane'],
  [/能源|电力|电网|光伏/u, 'power'],
  [/智造|制造|工业/u, 'factory'],
  [/物流|货运|仓储/u, 'parcel'],
  [/科技|算力|半导体|芯片|\b(?:AI|GPU)\b/iu, 'chip'],
] as const

const lists = [
  [/投标|招标|竞标|标书|应标|\b(?:tenders?|bids?|rfp)\b/iu, 'bid'],
  [/测试|验证|试点|实验|\b(?:poc|tests?|qa)\b/iu, 'flask'],
  [/周报|日报|月报|季报|年报|汇报|报告|复盘|\breports?\b/iu, 'report'],
  [/会议|例会|听记|纪要|\bmeetings?\b/iu, 'meeting'],
  [/客户|商机|售前|商务|\b(?:clients?|customers?|sales)\b/iu, 'briefcase'],
  [/知识|学习|阅读|培训|资料|笔记|\b(?:learning|notes?|reading)\b/iu, 'book'],
  [/灵感|创意|想法|\bideas?\b/iu, 'idea'],
  [/日程|排期|计划|\b(?:plans?|schedule)\b/iu, 'calendar'],
  [/家庭|家务|居家|\b(?:home|family)\b/iu, 'home'],
  [/个人|私人|生活|\bpersonal\b/iu, 'person'],
  [/开发|研发|编程|代码|\b(?:dev|code)\b/iu, 'code'],
] as const

const graphemes = typeof Intl.Segmenter === 'function'
  ? new Intl.Segmenter('zh', { granularity: 'grapheme' }) : null

function nameSeed(name: string) {
  let seed = 2166136261
  for (const char of name) seed = Math.imul(seed ^ char.codePointAt(0)!, 16777619) >>> 0
  return seed
}

// Missing swatches should survive sorting and archiving neighbouring lists.
export function listTint(name: string, color?: string) {
  if (color) return color
  const label = name.normalize('NFKC').trim()
  return listColors[label ? nameSeed(label) % listColors.length : 0]
}

export function nameMark(value: string, kind: 'list' | 'project', icon?: CatalogIcon | null) {
  const name = value.normalize('NFKC').trim()
  const symbol = kind === 'list' ? lists.find(([pattern]) => pattern.test(name)) : undefined
  const subject = icon && Object.hasOwn(catalogIcons,icon) ? icon : (symbol ?? projects.find(([pattern]) => pattern.test(name)))?.[1] ?? 'initial'
  const first = name.replace(/^[\p{P}\p{Z}]+/u, '') || name
  const initial = graphemes?.segment(first).containing(0)?.segment ?? Array.from(first)[0] ?? '·'
  const seed = nameSeed(name)
  const hue = (seed >>> 8) % 360
  const offset = (seed & 32 ? 1 : -1) * (36 + (seed & 31))
  return {
    subject,
    initial: /^[a-z]$/.test(initial) ? initial.toUpperCase() : initial,
    color: `oklch(81% .115 ${hue})`,
    tint: `oklch(81% .115 ${hue+offset})`,
    angle: (seed >>> 16) % 360,
    fold: .59 + (seed % 15) / 100,
  }
}
