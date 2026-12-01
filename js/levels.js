/* ============================================================
   ZERO SQUAD · 数据层
   干员 / 武器 / 建筑类型 / 威胁档案
   ============================================================ */

const WEAPONS = {
  rifle:   { name: 'AR-15 卡宾枪', short: 'AR-15', dmg: 46, rpm: 620, mag: 30, spread: 0.028, range: 30, noise: 16, reload: 2.0, auto: true },
  smg:     { name: 'MP5 冲锋枪',   short: 'MP5',   dmg: 28, rpm: 880, mag: 32, spread: 0.045, range: 20, noise: 13, reload: 1.7, auto: true },
  pistol:  { name: 'M9 手枪',      short: 'M9',    dmg: 34, rpm: 330, mag: 15, spread: 0.034, range: 18, noise: 12, reload: 1.5, auto: false },
  dmr:     { name: 'M14 精确步枪', short: 'M14',   dmg: 74, rpm: 210, mag: 12, spread: 0.010, range: 40, noise: 21, reload: 2.4, auto: false },
  shotgun: { name: 'M870 霰弹枪',  short: 'M870',  dmg: 20, rpm: 75,  mag: 6,  spread: 0.095, range: 13, noise: 22, reload: 2.7, auto: false, pellets: 7 },
  knife:   { name: '战术刀',       short: 'KNIFE', dmg: 45, rpm: 90,  mag: 99, spread: 0.10,  range: 1.2, noise: 2,  reload: 1, pellets: 1 }
};

const OPERATORS = [
  { id: 'op1', name: '秒表', code: 'LEAD',   role: '指挥 / 尖兵', weapon: 'rifle',  hp: 100, armor: 0.12, speed: 2.95, gadget: 'breach', strong: true,
    bio: '第一个人进门。先看门缝，再想怎么把门弄开。' },
  { id: 'op2', name: '老栓', code: 'SHIELD', role: '盾手',       weapon: 'pistol', hp: 130, armor: 0.34, speed: 2.25, gadget: 'light',  strong: true, shield: true,
    bio: '心率常年 62。举盾时连呼吸都像在数拍子。' },
  { id: 'op3', name: '小闪', code: 'BREACH', role: '破门手',     weapon: 'smg',    hp: 95,  armor: 0.10, speed: 3.15, gadget: 'flash',  strong: true,
    bio: 'C2、闪光、窥探镜都挂在他身上。屋子里最吵的总是他。' },
  { id: 'op4', name: '半边', code: 'MARK',   role: '后卫 / 精确射手', weapon: 'dmr', hp: 90,  armor: 0.08, speed: 2.7, gadget: 'medkit', strong: true,
    bio: '走得最慢，看得最远。最后进门，往往是他先扣扳机。' }
];

/* 建筑类型：决定随机生成的地形骨架 */
const BUILDING_TYPES = [
  { id: 'office',   name: '商办楼层',  site: ['城东 07 号楼', '旧城区商务中心', '新区写字楼'], corridor: 1, vcorr: 0, rooms: [4, 6], cell: [7, 11], threat: ['gun', 'gun', 'knife', 'hostage'] },
  { id: 'hotel',    name: '酒店客房层', site: ['滨江酒店 11 层', '火车站快捷酒店', '老城招待所'], corridor: 1, vcorr: 1, rooms: [4, 7], cell: [6, 9], threat: ['gun', 'knife', 'hostage', 'hostage'] },
  { id: 'apartment',name: '居民住宅层', site: ['沈家老宅 2 层', '城东 03 号楼', '棚改区 A 栋'], corridor: 2, vcorr: 1, rooms: [4, 6], cell: [6, 9], threat: ['gun', 'knife', 'knife', 'hostage'] },
  { id: 'warehouse',name: '仓储办公区', site: ['城西物流园 B 库', '冷杉岭林场仓房', '港区 4 号库'], corridor: 1, vcorr: 0, rooms: [3, 5], cell: [8, 13], threat: ['gun', 'gun', 'gun', 'knife'] }
];

/* 威胁档案：人类目标 1-2 发倒地 */
const THREATS = {
  gun:     { name: '持械歹徒',   hp: 56,  armor: 0,    speed: 2.55, weapon: 'rifle',  vision: 13.5, fov: 78,  melee: false, icon: 'GUN' },
  pistol:  { name: '持枪者',     hp: 50,  armor: 0,    speed: 2.7,  weapon: 'pistol', vision: 12,   fov: 80,  melee: false, icon: 'GUN' },
  knife:   { name: '持刀者',     hp: 44,  armor: 0,    speed: 3.25, weapon: null,     vision: 9,    fov: 100, melee: true,  icon: 'KNF' },
  monster: { name: '异常实体',   hp: 300, armor: 0.25, speed: 2.9,  weapon: null,     vision: 9,    fov: 360, melee: true,  boss: true, icon: 'UNK' },
  stalker: { name: '潜行者',     hp: 150, armor: 0.08, speed: 3.4,  weapon: null,     vision: 9,    fov: 360, melee: true,  boss: true, stalker: true, icon: 'UNK' }
};

/* 任务里的随机档案编号 */
/* 异常实体的随机能力池：每局抽 3 条，规则与破法一一对应 */
const ANOMALY_RULES = [
  { id: 'batswarm',  name: '化身蝙蝠群', desc: '被逼急就散成几十只蝙蝠逃跑',     counter: 'contain' },
  { id: 'undying',   name: '非致命伤不死', desc: '普通火力只能拖住它，杀不掉',   counter: 'onehit' },
  { id: 'bloodheal', name: '吸血回复',   desc: '咬到人，伤势立刻回满',           counter: 'nofly' },
  { id: 'sonar',     name: '循声索敌',   desc: '不靠眼睛，靠脚步和枪声定位',     counter: 'blackout' },
  { id: 'split',     name: '分裂增殖',   desc: '受创过半会分裂出多个幼体',       counter: 'onehit' },
  { id: 'thrall',    name: '转化血仆',   desc: '被它打中的人会短暂失去行动',     counter: 'flash' },
  { id: 'mimic',     name: '拟态潜伏',   desc: '平时伪装成人质，靠近才现形',     counter: 'mirror' }
];

/* 破法（演练项） */
const COUNTER_DEFS = {
  contain:  { name: '封退路', hint: '进门后封死入口，异常出不去' },
  blackout: { name: '夺黑暗', hint: '切断该区域照明，压掉它的感知' },
  nofly:    { name: '防近身', hint: '全程保持 2.5 米以上距离' },
  onehit:   { name: '一击毙', hint: '在过载窗口内精确火力收尾' },
  flash:    { name: '先手控场', hint: '破门前先丢闪光，抢下先手' },
  mirror:   { name: '认敌我', hint: '破门前用窥探镜确认房间内容' }
};

/* 难度档 */
const DIFFICULTIES = {
  recruit:  { name: '新兵', hint: '敌人反应慢、装甲少，闪光更有效', armor: 0.12, flashMul: 1.25, preAlert: 0, hitMul: 0.85, hpMul: 0.9 },
  standard: { name: '标准', hint: '默认参数',                       armor: 0.30, flashMul: 1.00, preAlert: 0, hitMul: 1.00, hpMul: 1.0 },
  veteran:  { name: '老兵', hint: '提前布防 · 装甲更多 · 闪光时间减半', armor: 0.55, flashMul: 0.5,  preAlert: 1, hitMul: 1.1, hpMul: 1.15 }
};


const BRIEF_TEMPLATES = [
  '指挥中心收到报警，建筑内出现武装人员活动，现场已有人员失联。',
  '不明身份人员占据该区域，监控在 20 分钟前中断。',
  '现场通报有人听到枪声与呼救，辖区警力已封锁外围。',
  '情报显示目标可能携带人质，且内部结构与图纸存在出入。',
  '该地址在过去 72 小时内出现多次异常报警，均无明显冲突痕迹。'
];

const RULE_TEMPLATES = [
  ['持械歹徒', '发现突击队后立即开火，会呼叫同伙。优先击杀可见威胁。'],
  ['持刀者',   '不持枪，但近距离冲锋速度极快。保持距离，先手压制。'],
  ['人质',     '人质可能在任意房间。闪光弹会让挟持者在数秒内失去行动能力。'],
  ['异常实体', '常规弹丸对其伤害有限。强光照射、闪光弹能压制其行动。'],
  ['门',       '每扇门后都可能有威胁。窥探镜可以在破门前确认房间内容。'],
  ['C2 破门',  '爆炸会震晕房间内所有目标 3 秒，是进入高危房间的标准手段。']
];
