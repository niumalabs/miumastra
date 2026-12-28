import { listColors } from './list-colors.ts'

import { catalogIcons, type CatalogIcon } from './icon-library.ts'
export { catalogIcons, type CatalogIcon }

// Display only. These symbols have no role in assigning tasks or classifying messages.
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

// Fill gaps only, preserving the original matches for existing names.
const extraThemes = [
  [/智能体|机器人|数字员工|大模型|\b(?:agents?|llm)\b/iu, 'bot'],
  [/云平台|云计算|公有云|私有云|\b(?:iaas|paas)\b/iu, 'cloud'],
  [/服务器|数据中心|\bidc\b/iu, 'server'],
  [/数据库|数据仓库|数据存储/u, 'database'],
  [/安全|合规|防护/u, 'shield'],
  [/容器|架构|集群|\bk8s\b/iu, 'layers'],
  [/银行|证券|金融|保险/u, 'bank'],
  [/医疗|医院|医药/u, 'hospital'],
  [/教育|学校|大学|校园/u, 'school'],
  [/铁路|地铁|轨道|高铁/u, 'train'],
  [/汽车|车联网/u, 'car'],
  [/园区|楼宇|建筑/u, 'building'],
  [/海外|国际|外贸/u, 'globe'],
  [/合同|签约|协议/u, 'contract'],
  [/报价|预算|采购/u, 'price'],
  [/路演|演示|\bdemo\b/iu, 'presentation'],
  [/团队|协作/u, 'team'],
  [/回访|电话/u, 'phone'],
  [/里程碑|交付/u, 'flag'],
  [/邮件|邮箱/u, 'mail'],
  [/旅行|旅游|户外/u, 'mountain'],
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
  const subject = icon && Object.hasOwn(catalogIcons,icon) ? icon
    : (symbol ?? projects.find(([pattern]) => pattern.test(name))
      ?? extraThemes.find(([pattern]) => pattern.test(name)))?.[1] ?? 'initial'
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
  } as const
}
