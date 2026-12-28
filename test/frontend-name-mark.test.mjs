import test from 'node:test'
import assert from 'node:assert/strict'
import { catalogIcons, findIcons, iconGroups } from '../frontend/src/workbench/catalog/icon-library.ts'
import { listTint, nameMark } from '../frontend/src/workbench/catalog/name-mark.ts'
import { listColors } from '../frontend/src/workbench/catalog/list-colors.ts'

test('常用清单有独立图案，项目保留行业图案', () => {
  const examples = {
    客户项目:'briefcase', 投标相关:'bid', 'ＰＯＣ 与测试':'flask', 周报与知识沉淀:'report',
    个人事务:'person', 客户会议纪要:'meeting', 知识库:'book', 灵感:'idea',
    下周计划:'calendar', 家庭:'home', 研发:'code', 四川航空:'plane',
  }
  for (const [name,subject] of Object.entries(examples)) assert.equal(nameMark(name,'list').subject,subject,name)
  assert.equal(nameMark('中移物联网客户','project').subject,'network')
  assert.equal(nameMark('中移物联网客户','list').subject,'briefcase')
  assert.equal(nameMark('投标相关','project').subject,'initial')
})

test('完整名称决定底纹，统一全半角与首尾空格，保留用户颜色', () => {
  assert.deepEqual(nameMark(' ＰＯＣ ','list'),nameMark('POC','list'))
  assert.equal(listTint(' ＰＯＣ '),listTint('POC'))
  assert.ok(listColors.includes(listTint('研发')))
  assert.equal(listTint('研发','#101014'),'#101014')
  assert.equal(listTint('POC','#101014'),'#101014')
  const a=nameMark('客户一组','list'), b=nameMark('客户二组','list')
  assert.equal(a.subject,b.subject)
  assert.notDeepEqual([a.angle,a.tint,a.fold],[b.angle,b.tint,b.fold])
  assert.deepEqual(nameMark('客户一组','list'),a)
})

test('未命中主题的名称取完整首字，忽略前导标点', () => {
  for (const [name,first] of [['【远航】','远'],['# atlas','A'],['👩🏽‍💻 随手记','👩🏽‍💻'],['   ','·']]) {
    const mark=nameMark(name,'list')
    assert.equal(mark.subject,'initial')
    assert.equal(mark.initial,first)
  }
})

test('图标分类完整，跨分类搜索支持别名、全角与大小写', () => {
  const grouped=iconGroups.flatMap(group=>findIcons(group,''))
  assert.deepEqual(grouped.sort(),Object.keys(catalogIcons).sort())
  for (const group of iconGroups) assert.equal(findIcons(group,'').length,12)
  for (const [query,key] of [[' ＰＯＣ ','flask'],['gpu','chip'],['Agent','bot'],['签约','contract'],['报价','price']])
    assert.ok(findIcons('生活',query).includes(key),query)
  assert.deepEqual(findIcons('办公','AI'),['chip','bot'])
  assert.deepEqual(findIcons('办公','无此图标'),[])
})

test('新主题补充首字模式，兼容已有图案和手选覆盖', () => {
  for(const [name,icon] of [['云平台','cloud'],['合同','contract'],['数据库','database'],['医疗','hospital'],['智能体','bot']]){
    assert.equal(nameMark(name,'project').subject,icon)
    assert.equal(nameMark(name,'list').subject,icon)
    assert.equal(nameMark(name,'list','plane').subject,'plane')
  }
  assert.equal(nameMark('客户合同','list').subject,'briefcase')
  assert.equal(nameMark('航空云平台','project').subject,'plane')
})
