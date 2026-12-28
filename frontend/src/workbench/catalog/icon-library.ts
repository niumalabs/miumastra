// Shared by both pickers. New silhouettes use a 24×24 grid, with optional inset strokes.
// The original 17 marks retain their multi-layer artwork in CatalogMark.vue.
export const iconGroups = ['办公','售前','技术','行业','生活'] as const
export type IconGroup = typeof iconGroups[number]
function glyph(group: IconGroup, label: string, keywords: string, shape?: string, detail?: string) {
  return { group, label, keywords, shape, detail }
}

export const catalogIcons = {
  meeting: glyph('办公','会议','交流 沟通 消息 会谈 聊天'),
  calendar: glyph('办公','日历','日程 排期 计划 时间'),
  report: glyph('办公','报告','汇报 统计 周报 日报 数据 复盘'),
  book: glyph('办公','书籍','知识 阅读 学习 资料 手册'),
  idea: glyph('办公','灵感','灯泡 创意 想法'),
  mail: glyph('办公','邮件','信封 邮箱 email','M4 3h16q3 0 3 3v12q0 3-3 3H4q-3 0-3-3V6q0-3 3-3Z','M4 7l8 6 8-6'),
  folder: glyph('办公','文件夹','文档 档案 归档 资料 项目','M1 6q0-3 3-3h5l3 3h8q3 0 3 3v9q0 3-3 3H4q-3 0-3-3Z','M4 10h16'),
  pencil: glyph('办公','笔记','写作 记录 编辑 备忘','M2 16 16 2q1.5-1.5 3 0l3 3q1.5 1.5 0 3L8 22l-7 1Z','m14 6 4 4M5 17l2 2'),
  clock: glyph('办公','时钟','时间 截止 期限 提醒 定时','M23 12a11 11 0 1 1-22 0 11 11 0 1 1 22 0','M12 5v7l5 3'),
  check: glyph('办公','待办','任务 清单 完成 勾选 todo','M8 1h8v4H8zM6 3v4h12V3h1q3 0 3 3v14q0 3-3 3H5q-3 0-3-3V6q0-3 3-3Z','m7 14 3 3 7-7'),
  pin: glyph('办公','地点','定位 出差 地址 地图 到访','M12 24Q2 14 2 10a10 10 0 1 1 20 0q0 4-10 14M16 10a4 4 0 1 1-8 0 4 4 0 1 1 8 0'),
  mic: glyph('办公','听记','麦克风 语音 录音 会议 纪要','M7 6a5 5 0 0 1 10 0v4a5 5 0 0 1-10 0ZM2 9h3v1a7 7 0 1 0 14 0V9h3v1q0 8-8.5 10v1H17v2H7v-2h3.5v-1Q2 18 2 10Z'),

  briefcase: glyph('售前','公文包','客户 销售 商务 商机 工作'),
  bid: glyph('售前','投标','招标 标书 应标 rfp'),
  flask: glyph('售前','实验','测试 验证 试点 poc qa'),
  target: glyph('售前','目标','靶心 重点 需求 销售 okr','M23 12a11 11 0 1 1-22 0 11 11 0 1 1 22 0M19.8 12a7.8 7.8 0 1 1-15.6 0 7.8 7.8 0 1 1 15.6 0M16.8 12a4.8 4.8 0 1 1-9.6 0 4.8 4.8 0 1 1 9.6 0'),
  presentation: glyph('售前','演示','方案 汇报 演讲 培训 ppt demo 路演','M1 2h22v3h-1v12h-8l5 5h-4l-3-3-3 3H5l5-5H2V5H1Z','m6 13 4-5 3 3 5-5'),
  team: glyph('售前','团队','客户 协作 合作 人员 伙伴 多人','M14 8a5 5 0 1 1-10 0 5 5 0 1 1 10 0M1 21q0-7 8-7t8 7ZM15 4q7-1 7 4t-7 4q3-4 0-8M16 14q8 0 8 7h-5q0-4-3-7'),
  trophy: glyph('售前','奖杯','中标 赢单 荣誉 奖励 成果','M5 2h14v2h5q0 10-8 10l-2 2v3h4v3H6v-3h4v-3l-2-2Q0 14 0 4h5ZM5 7H3q0 3 3 4ZM19 7h2q0 3-3 4Z'),
  phone: glyph('售前','电话','联系 客户 回访 跟进 沟通','M6 1q2-1 3 2l2 5-4 3q2 4 6 6l3-4 5 2q3 1 2 3l-2 4Q14 25 6 17T2 3Z'),
  contract: glyph('售前','合同','签约 协议 订单 商务','M3 1h17v11l-8 8-1 3H3ZM13 23l1-4 7-7 3 3-7 7Z','M7 6h9M7 10h7M7 15h3'),
  price: glyph('售前','报价','标签 价格 预算 费用 采购','M1 3q0-2 2-2h10l10 10q1 1 0 2L13 23q-1 1-2 0L1 13ZM9 7a2.2 2.2 0 1 1-4.4 0 2.2 2.2 0 1 1 4.4 0'),
  flag: glyph('售前','里程碑','旗帜 计划 交付 节点 进度','M3 1h3v2C12-1 16 7 22 2v12c-6 5-10-3-16 1v8H3Z'),
  trend: glyph('售前','增长','趋势 业绩 营收 经营 商机','M0 17 8 9l5 5 6-7h-5V3h10v11h-4v-4l-7 9-5-5-5 6Z'),

  code: glyph('技术','代码','开发 编程 研发 api'),
  network: glyph('技术','网络','物联网 通信 节点 拓扑 iot'),
  chip: glyph('技术','芯片','算力 半导体 硬件 gpu cpu ai'),
  bot: glyph('技术','机器人','智能体 人工智能 数字员工 助手 模型 agent ai llm','M10.5 2h3v4H18q3 0 3 3v2h3v6h-3v1q0 4-4 4H7q-4 0-4-4v-1H0v-6h3V9q0-3 3-3h4.5Z','M8 11v2m8-2v2m-6 4h4'),
  cloud: glyph('技术','云平台','云计算 云服务 私有云 公有云 cloud paas iaas','M6 20a6 6 0 0 1-1-12 8 8 0 0 1 15 2 5.1 5.1 0 0 1-1 10Z'),
  server: glyph('技术','服务器','主机 机架 运维 算力 idc','M3 2h18q2 0 2 2v5q0 2-2 2H3q-2 0-2-2V4q0-2 2-2M3 13h18q2 0 2 2v5q0 2-2 2H3q-2 0-2-2v-5q0-2 2-2','M5 6.5h.5m8 0H19M5 17.5h.5m8 0H19'),
  database: glyph('技术','数据库','存储 数据 备份 sql db','M2 5a10 4 0 0 1 20 0v14a10 4 0 0 1-20 0Z','M3 7q9 5 18 0M3 14q9 5 18 0'),
  lock: glyph('技术','锁','权限 密码 隐私 授权','M5 10V8a7 7 0 1 1 14 0v2h1q2 0 2 2v9q0 2-2 2H4q-2 0-2-2v-9q0-2 2-2ZM8 10h8V8a4 4 0 1 0-8 0Z','M12 15v3'),
  bug: glyph('技术','缺陷','故障 排障 问题 修复 bug','M5 10h14v6a7 7 0 0 1-14 0ZM7 8a5 5 0 0 1 10 0ZM1 6l4 4v3L0 9ZM23 6l-4 4v3l5-4ZM0 14h5v3H0ZM19 14h5v3h-5ZM6 18l2 2-5 4-2-2ZM18 18l-2 2 5 4 2-2Z','M12 12v7'),
  terminal: glyph('技术','终端','命令 脚本 自动化 shell cli','M4 3h16q3 0 3 3v12q0 3-3 3H4q-3 0-3-3V6q0-3 3-3','m6 8 4 4-4 4m7 0h5'),
  layers: glyph('技术','架构','集群 容器 平台 k8s 虚拟化','M0 7 12 1l12 6-12 6ZM0 12l3-1.5L12 15l9-4.5 3 1.5-12 6ZM0 17l3-1.5L12 20l9-4.5 3 1.5-12 6Z'),
  shield: glyph('技术','安全','防护 风险 合规 审计 安保','M12 0Q18 4 22 4q1 14-10 20Q1 18 2 4q4 0 10-4','m7 12 3 3 7-7'),

  plane: glyph('行业','飞机','航空 机场 出差 出行 航班'),
  power: glyph('行业','能源','电力 电网 闪电 光伏'),
  factory: glyph('行业','工厂','智造 制造 生产 工业'),
  parcel: glyph('行业','包裹','物流 仓储 货运 快递'),
  bank: glyph('行业','银行','金融 证券 保险 政务 政府','M0 7 12 1l12 6v2H0ZM3 11h4v8H3ZM10 11h4v8h-4ZM17 11h4v8h-4ZM1 21h22v3H1Z'),
  hospital: glyph('行业','医院','医疗 卫生 医药 健康','M5 1h14q4 0 4 4v14q0 4-4 4H5q-4 0-4-4V5q0-4 4-4M10 5v5H5v4h5v5h4v-5h5v-4h-5V5Z'),
  school: glyph('行业','教育','大学 学校 院校 校园 学习 培训','M0 8 12 2l12 6-12 6ZM5 13l7 3.5 7-3.5v6q-7 5-14 0ZM21 12l2-1v9h-2Z'),
  train: glyph('行业','轨道','交通 铁路 高铁 地铁 火车','M3 5q0-4 4-4h10q4 0 4 4v11q0 4-4 4H7q-4 0-4-4ZM6 5v6h12V5ZM6 20h4l-3 4H3ZM14 20h4l3 4h-4Z','M7 15h.3m9.4 0h.3'),
  car: glyph('行业','汽车','车辆 交通 出行 新能源车','M2 10l3-7h14l3 7q2 1 2 4v5h-2v3h-4v-3H6v3H2v-3H0v-5q0-3 2-4ZM5 10h14l-2-5H7Z','M4 14h2m12 0h2'),
  building: glyph('行业','楼宇','建筑 房产 园区 企业 公司 城市','M2 23V2h13v21h-5v-5H7v5ZM17 23V9h5v14Z','M6 7h.5m4 0h.5M6 12h.5m4 0h.5'),
  globe: glyph('行业','全球','国际 外贸 海外 互联网 地球','M23 12a11 11 0 1 1-22 0 11 11 0 1 1 22 0','M2 12h20M12 2q-9 10 0 20 9-10 0-20'),
  antenna: glyph('行业','通信','运营商 基站 无线 电信 移动 wifi 5g','M0 8Q12-3 24 8l-2.7 3Q12 2 2.7 11ZM5 13q7-7 14 0l-3 3q-4-4-8 0ZM15 20a3 3 0 1 1-6 0 3 3 0 1 1 6 0'),

  home: glyph('生活','家庭','居家 住宅 家务 房子'),
  person: glyph('生活','个人','私人 自己 人像'),
  star: glyph('生活','星星','重点 收藏 星标 优先','M12 0l3.7 7.5L24 9l-6 6 1.5 8-7.5-4-7.5 4L6 15 0 9l8.3-1.5Z'),
  heart: glyph('生活','爱心','喜欢 健康 关爱 公益','M12 23 2 13C-5 4 6-3 12 5 18-3 29 4 22 13Z'),
  coffee: glyph('生活','咖啡','休息 茶 餐饮 饮品','M1 7h17v2h3q3 0 3 4t-7 5q-1 3-7 3t-7-4ZM18 11v4q5 0 3-4ZM5 1h3v4H5ZM11 1h3v4h-3Z'),
  camera: glyph('生活','相机','照片 摄影 拍照 图片','M1 8q0-3 3-3h3l2-3h6l2 3h3q3 0 3 3v11q0 3-3 3H4q-3 0-3-3ZM18 13a6 6 0 1 1-12 0 6 6 0 1 1 12 0M15.5 13a3.5 3.5 0 1 1-7 0 3.5 3.5 0 1 1 7 0'),
  music: glyph('生活','音乐','音频 歌曲 娱乐','M7 4l15-3v15a4.5 4 0 1 1-3-3.8V7L10 9v10a4.5 4 0 1 1-3-3.8Z'),
  gift: glyph('生活','礼物','节日 生日 礼品 活动','M10 7Q1 1 7 0q4 0 5 5 1-5 5-5 6 1-3 7ZM1 7h9.5v5H1ZM13.5 7H23v5h-9.5ZM3 14h7.5v9H3ZM13.5 14H21v9h-7.5Z'),
  leaf: glyph('生活','绿叶','自然 环保 生态 成长 农业','M4 19Q-4 5 22 1q3 25-16 20l-3 3-2-2Z','M5 19 17 7'),
  cart: glyph('生活','购物','消费 商场 电商 零售 采购','M0 2h5l1 4h18l-3 11H6L3 5H0ZM11 21a2.5 2.5 0 1 1-5 0 2.5 2.5 0 1 1 5 0M21 21a2.5 2.5 0 1 1-5 0 2.5 2.5 0 1 1 5 0'),
  mountain: glyph('生活','旅行','运动 登山 户外 旅游 风景','M0 22 10 4l6 11 3-5 5 12ZM7 14l3-2 3 2-3-6ZM23 5a3.5 3.5 0 1 1-7 0 3.5 3.5 0 1 1 7 0'),
  game: glyph('生活','游戏','娱乐 兴趣 爱好 手柄','M1 11q1-7 6-7h10q5 0 6 7l1 6q0 7-8-1H8q-8 8-8 1Z','M4 11h6M7 8v6m9-3h.1m3-2h.1'),
}
export type CatalogIcon = keyof typeof catalogIcons
const keys = Object.keys(catalogIcons) as CatalogIcon[]
export function findIcons(group: IconGroup, query: string) {
  const term = query.normalize('NFKC').trim().toLowerCase()
  // Short Latin queries like AI should not return unrelated keys such as mail or train.
  const prefix = /^[a-z0-9]+$/.test(term)
  return keys.filter(key => {
    const icon = catalogIcons[key]
    if (!term) return icon.group === group
    return [key,icon.label,icon.group,...icon.keywords.split(' ')].some(word =>
      prefix ? word.startsWith(term) : word.includes(term))
  })
}
