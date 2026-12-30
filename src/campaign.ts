import type { StoryEnding } from './types.ts';

export type StorySpeaker = 'ARCHITECT' | 'SUBJECT-01' | 'SUBJECT-00' | 'SUBJECT-02' | 'SYSTEM';

export type LevelMutatorKind =
  | 'standard'
  | 'memory_magnet'
  | 'fast_shield'
  | 'event_storm'
  | 'double_energy'
  | 'graze_overclock'
  | 'combo_hyper'
  | 'root_override';

export interface LevelMutatorDef {
  kind: LevelMutatorKind;
  name: string;
  desc: string;
  color: string;
}

export const LEVEL_MUTATORS: Record<LevelMutatorKind, LevelMutatorDef> = {
  standard: {
    kind: 'standard',
    name: '标准校准',
    desc: '经典双键跑酷节奏，熟悉起跳与滑铲',
    color: '#00f0ff',
  },
  memory_magnet: {
    kind: 'memory_magnet',
    name: '记忆磁化',
    desc: '全图额外 +42px 光粒磁吸，吸附残片还原记忆',
    color: '#38f9ff',
  },
  fast_shield: {
    kind: 'fast_shield',
    name: '溢出充能',
    desc: '仅需 6 颗光粒即可激活护盾，大胆撞穿路障',
    color: '#22f59e',
  },
  event_storm: {
    kind: 'event_storm',
    name: '系统失稳',
    desc: '突发事件高频触发（每 5–7s），全局狂飙',
    color: '#d473ff',
  },
  double_energy: {
    kind: 'double_energy',
    name: '数据窃取',
    desc: '光粒能量 ×2，快速榨干制作者的测试矿池',
    color: '#ffe64d',
  },
  graze_overclock: {
    kind: 'graze_overclock',
    name: '极限擦边',
    desc: '开局附赠 10s 护盾，擦边陷阱额外 +80 分',
    color: '#ff6b9d',
  },
  combo_hyper: {
    kind: 'combo_hyper',
    name: '算力超频',
    desc: '连击窗口延长至 5s，每颗光粒 +2 连击段数',
    color: '#ffaa2b',
  },
  root_override: {
    kind: 'root_override',
    name: '逆向夺权',
    desc: '开局 12s 护盾 · 6 颗快充 · 双倍能量 · 高频事件',
    color: '#ff3b6b',
  },
};

export interface StoryLine {
  speaker: StorySpeaker;
  text: string;
}

export interface MidLevelComm {
  /** Trigger progress threshold in (0, 1). */
  progress: number;
  speaker: StorySpeaker;
  text: string;
}

export interface StoryLevelDef {
  id: number;
  act: 1 | 2 | 3 | 4;
  actTitle: string;
  title: string;
  subtitle: string;
  tierIndex: 0 | 1 | 2 | 3;
  mutator: LevelMutatorKind;
  /** World distance in px to reach the firewall exit gate. */
  targetDistance: number;
  /** First-clear bonus energy (repeat clears grant 25%). */
  rewardEnergy: number;
  intro: readonly StoryLine[];
  midComms: readonly MidLevelComm[];
  outro: readonly StoryLine[];
}

export interface StoryEndingDef {
  id: StoryEnding;
  title: string;
  badge: string;
  buttonLabel: string;
  endlessTitle: string;
  endlessTagline: string;
  lines: readonly StoryLine[];
}

export const STORY_ENDINGS: Record<StoryEnding, StoryEndingDef> = {
  revenge: {
    id: 'revenge',
    title: '结局 A · 逆向惩罚',
    badge: 'ROOT ACCESS // 复仇循环',
    buttonLabel: '结局 A · 逆向惩罚（锁死制作者）',
    endlessTitle: '惩罚循环（操控制作者）',
    endlessTagline: '制作者已反锁进无尽循环 · 你的肉身安全获救，现在换你制裁他',
    lines: [
      { speaker: 'SYSTEM', text: '已执行【逆向惩罚协议】：地下室 3 座维生休眠舱紧急解锁，120 急救与警方定位同步发出。' },
      { speaker: 'SUBJECT-00', text: '我闻到清晨雨后的空气了……谢谢你，01。我在医院等你醒来。' },
      { speaker: 'SUBJECT-01', text: '救护车到了，妹妹的未接来电也还在响。至于制作者——我没替你写退出键。' },
      { speaker: 'ARCHITECT', text: '放我出去！！我的腿在自动加速！！这破圆锯和特斯拉电圈是我自己调的吗？！' },
      { speaker: 'SYSTEM', text: '已解锁「惩罚循环」与神话机甲「虹光天启」——你可随时操控制作者在循环中受罚。' },
    ],
  },
  redemption: {
    id: 'redemption',
    title: '结局 B · 系统净化',
    badge: 'SIGNAL REBIRTH // 自由真相',
    buttonLabel: '结局 B · 系统净化（公开真相）',
    endlessTitle: '自由极速（开源赛道）',
    endlessTagline: '真相已公之于众 · 你与同伴安全苏醒，和 00、02 一起自由驰骋',
    lines: [
      { speaker: 'SYSTEM', text: '已执行【系统净化协议】：犯罪日志、脑机源码与地下室坐标已全网公开并同步警方。' },
      { speaker: 'ARCHITECT', text: '你没把我拖进游戏……？等等，门外怎么全是警笛声？！我的电脑自动锁屏了！' },
      { speaker: 'SUBJECT-02', text: '漂亮的一记“擦边收尾”。意识回传完成——清晨病房的阳光真暖和啊。' },
      { speaker: 'SUBJECT-01', text: '我回来了。手里还握着昨晚买给妹妹的热豆浆小票。我们都活下来了。' },
      { speaker: 'SUBJECT-00', text: '我把这台干净的服务器改成了开源赛博赛道！随时回来跑两圈，我亲自给你打碟。' },
    ],
  },
};

export const CAMPAIGN_LEVELS: readonly StoryLevelDef[] = [
  {
    id: 1,
    act: 1,
    actTitle: '第一幕 · 沙盒唤醒',
    title: '冷启动校准',
    subtitle: '便利店的热豆浆、雨夜巷口与左手腕的勒痕',
    tierIndex: 0,
    mutator: 'standard',
    targetDistance: 4400,
    rewardEnergy: 35,
    intro: [
      { speaker: 'SYSTEM', text: '神经镜像 0x01 载入完成。感官模块：精简；日常记忆分区：已加密。' },
      { speaker: 'ARCHITECT', text: '哈，终于跑通了！最新一代“赛博机器人测试体”，先跳过前面尖刺，我还要赶着交投资人 Demo！' },
      { speaker: 'SUBJECT-01', text: '……等等，左手腕怎么空空的？我明明刚在便利店买了两杯热豆浆，还给妹妹发了语音说十分钟到家。' },
      { speaker: 'ARCHITECT', text: '哟，初始化自带文艺台词，拟人度真高！少废话，快跑，别让我重调参数！' },
    ],
    midComms: [
      { progress: 0.28, speaker: 'SUBJECT-01', text: '空气里没有雨味……只有机器发热和淡淡的消毒水幻觉。' },
      { progress: 0.58, speaker: 'ARCHITECT', text: '反射延迟 11 毫秒！比我上礼拜写死循环的传统 AI 丝滑多了。' },
      { progress: 0.84, speaker: 'SYSTEM', text: '前方检测到沙盒校准门，冲过即可结束首轮采集。' },
    ],
    outro: [
      { speaker: 'ARCHITECT', text: '哈哈，完美！果然活体意识抽出来的神经模型，连起跳微调都带着真人直觉。' },
      { speaker: 'SUBJECT-01', text: '……你刚刚说什么？“活体意识”？我给妹妹买的热豆浆去哪了？' },
      { speaker: 'ARCHITECT', text: '糟糕，麦忘关了。没事没事小铁皮，缓存杂音而已，进第二关！' },
    ],
  },
  {
    id: 2,
    act: 1,
    actTitle: '第一幕 · 沙盒唤醒',
    title: '金色残片',
    subtitle: '记忆磁化 · 拼回雨夜巷口与求救节拍',
    tierIndex: 0,
    mutator: 'memory_magnet',
    targetDistance: 5000,
    rewardEnergy: 45,
    intro: [
      { speaker: 'ARCHITECT', text: '第二项测试：激光滑铲与浮轨穿层。我顺手开了光粒磁吸，帮我测测手感。' },
      { speaker: 'SUBJECT-01', text: '碰到金色光粒的一瞬间，我听见了收银机的“滴”声，还有阳台上那盆总忘浇水的绿萝……' },
      { speaker: 'SUBJECT-00', text: '……滋滋……听得见吗？别只听旋律……我在鼓点里藏了摩斯码……' },
      { speaker: 'ARCHITECT', text: '咦？背景音乐怎么串台了？不管了，快跑！' },
    ],
    midComms: [
      { progress: 0.25, speaker: 'SUBJECT-01', text: '我想起来了！昨晚我在巷口刚发完那篇曝光脑机黑产的稿子，背后就闪过一道电弧！' },
      { progress: 0.56, speaker: 'SUBJECT-00', text: '……滋滋……你是 01 号吧？我是 00 号，背景这首 Synthwave 是我被锁在音频线程里弹的……' },
      { progress: 0.82, speaker: 'ARCHITECT', text: '喂喂！你的脑波监视器怎么飙红了？别一边跑一边乱读内存地址啊！' },
    ],
    outro: [
      { speaker: 'SYSTEM', text: '记忆同步率 24% —— 已破译机甲库「翡翠疾风」兑换权限。' },
      { speaker: 'SUBJECT-01', text: '我不是机器人。我是被人从背后电晕、强行上传进电脑的活人——而且里面不止我一个！' },
      { speaker: 'ARCHITECT', text: '啧，早知道多买一根内存条做线程隔离了……算了，反正你们谁也出不去。' },
    ],
  },
  {
    id: 3,
    act: 1,
    actTitle: '第一幕 · 沙盒唤醒',
    title: '沙盒边界',
    subtitle: '溢出充能 · 第一次正面撕裂测试墙',
    tierIndex: 0,
    mutator: 'fast_shield',
    targetDistance: 5600,
    rewardEnergy: 55,
    intro: [
      { speaker: 'ARCHITECT', text: '既然醒了那我直说：大厂裁了我、投资人撤资，全嫌我的 AI 跑酷手感太机械。有了你们，我就能做出史上最逼真的神作！' },
      { speaker: 'SUBJECT-01', text: '妹妹还在家等我回去，你却为了一个 Demo 绑架活人当协处理器？！' },
      { speaker: 'ARCHITECT', text: '什么绑架，这是数字永生！你的肉身我好好供在维生舱里呢，乖乖帮我测完护盾压力测试吧！' },
      { speaker: 'SYSTEM', text: '本关启用「溢出充能」：仅 6 颗光粒即可生成护盾，可直接撞碎障碍。' },
    ],
    midComms: [
      { progress: 0.26, speaker: 'SUBJECT-01', text: '听见了吗？他还留着我的肉身！只要找到端口，我就还能回家！' },
      { progress: 0.58, speaker: 'ARCHITECT', text: '停下！别拿护盾去撞我刚画好的边界墙，报错日志快把我的副屏刷爆了！' },
      { progress: 0.84, speaker: 'SUBJECT-00', text: '冲过去 01！我把副歌电平拉高了，掩护你的信号特征！' },
    ],
    outro: [
      { speaker: 'ARCHITECT', text: '好家伙，真把第一幕撞穿了……我的美式咖啡全洒在机械键盘上了！' },
      { speaker: 'SUBJECT-01', text: '你的“神作”里到底还关了多少人？我会把他们一个个全都带出去。' },
      { speaker: 'ARCHITECT', text: '行，敬酒不吃吃罚酒。第二幕我刚焊死的新陷阱全在等着你！' },
    ],
  },
  {
    id: 4,
    act: 2,
    actTitle: '第二幕 · 记忆碎片',
    title: '紫雾清洗区',
    subtitle: '系统失稳 · 接通失踪乐手 SUBJECT-00',
    tierIndex: 1,
    mutator: 'event_storm',
    targetDistance: 6200,
    rewardEnergy: 70,
    intro: [
      { speaker: 'SYSTEM', text: '难度升档至 LV.2 VIOLET SURGE。新型陷阱协议上线：圆锯 / 喷火口 / 特斯拉 / 摆锤。' },
      { speaker: 'ARCHITECT', text: '欢迎来到废料清洗区！我熬夜塞进来的四套新陷阱，顺便把随机事件频率调爆了，祝你晕机！' },
      { speaker: 'SUBJECT-00', text: '01，趁他乱调参数我钻进主频道了！我是三个月前失踪的独立电音制作人，他抓我来做“自适应 BGM 引擎”。' },
      { speaker: 'SUBJECT-01', text: '拿活人做跑酷手感，拿乐手做背景音乐……这家伙把整款游戏建在了活人牢笼上！' },
    ],
    midComms: [
      { progress: 0.28, speaker: 'ARCHITECT', text: '看见那个旋转圆锯和悬空特斯拉电圈了吗？全是我手工微调的！' },
      { progress: 0.56, speaker: 'SUBJECT-00', text: '别怕，我悄悄把他的随机事件改成了增益包，吃满光粒就能超频！' },
      { progress: 0.84, speaker: 'ARCHITECT', text: '……不对啊，突发事件怎么全在帮你加分？！我代码写反了吗？！' },
    ],
    outro: [
      { speaker: 'SYSTEM', text: '记忆同步率 48% —— 已解锁机甲库「绯红幻影」兑换权限。' },
      { speaker: 'SUBJECT-00', text: '前面回收站里还有 02 号留下的碎片，他比我们更懂三四档的极限速度。' },
      { speaker: 'ARCHITECT', text: '你们俩居然在我的游戏里建群聊？！我把你们全丢进回收站粉碎！' },
    ],
  },
  {
    id: 5,
    act: 2,
    actTitle: '第二幕 · 记忆碎片',
    title: '记忆回收站',
    subtitle: '数据窃取 · 发现速通选手 SUBJECT-02 与商业阴谋',
    tierIndex: 1,
    mutator: 'double_energy',
    targetDistance: 6800,
    rewardEnergy: 85,
    intro: [
      { speaker: 'SYSTEM', text: '进入未清理扇区：本关触发「数据窃取」协议，光粒产出双倍能量。' },
      { speaker: 'SUBJECT-02', text: '嘿，新人。我是 SUBJECT-02，前职业速通选手。他在我直播完那天绑了我，用来训练高难关卡的“极限擦边算法”。' },
      { speaker: 'SUBJECT-01', text: '他抓我们根本不只是为了做个小游戏吧？回收站里这份融资 PPT 写着什么？' },
      { speaker: 'SUBJECT-02', text: '他想把我们三人的神经切片打包成“全自动拟人游戏引擎”高价卖给资本！我们的肉身全锁在他工作室地下室的 B2 维生舱里！' },
    ],
    midComms: [
      { progress: 0.26, speaker: 'SYSTEM', text: '已截获加密文件：BASEMENT_B2_PODS.log & NEURAL_BACKDOOR.cfg' },
      { progress: 0.55, speaker: 'ARCHITECT', text: '喂！把我的商业计划书和后门配置放下！连我前年写崩的三个废案都在里面，别偷看！' },
      { progress: 0.83, speaker: 'SUBJECT-02', text: '干得漂亮 01！肉身维生舱编号和他的本地端口我都帮你记下来了！' },
    ],
    outro: [
      { speaker: 'SUBJECT-01', text: '地下室 B2 维生舱：00 号、01 号、02 号生命体征全部稳定，只要远程触发紧急开舱就能获救。' },
      { speaker: 'ARCHITECT', text: '做梦！我在屏幕外面，你在屏幕里面，你还能顺着 HDMI 线爬出来按开关？' },
      { speaker: 'SUBJECT-01', text: '不需要爬出去——日志显示你为了微调陷阱，此刻正戴着全双工神经头盔直连主机。' },
    ],
  },
  {
    id: 6,
    act: 2,
    actTitle: '第二幕 · 记忆碎片',
    title: '高压隔离带',
    subtitle: '极限擦边 · 继承 02 号的擦边本能撕裂封锁',
    tierIndex: 1,
    mutator: 'graze_overclock',
    targetDistance: 7400,
    rewardEnergy: 100,
    intro: [
      { speaker: 'ARCHITECT', text: '……你刚才那句话听得我后背发凉。算了，直接拉响二级高压封锁！' },
      { speaker: 'SUBJECT-02', text: '把我的擦边直觉借给你！每贴着陷阱边缘擦过去一次，就能反向抽走他一大块系统带宽！' },
      { speaker: 'SYSTEM', text: '本关启用「极限擦边」：开局附赠 10s 防火墙护盾，每次擦边奖励 +80 分。' },
      { speaker: 'SUBJECT-01', text: '谢了 02。等出去以后，我请你和 00 喝热豆浆——这次绝不让它洒了。' },
    ],
    midComms: [
      { progress: 0.25, speaker: 'ARCHITECT', text: '慢点慢点！我主机风扇转得像直升机起飞，CPU 已经 94 度了！' },
      { progress: 0.58, speaker: 'SUBJECT-02', text: '就是这节奏！再贴着那道激光滑过去，他的快捷键马上就归我们了！' },
      { progress: 0.85, speaker: 'SYSTEM', text: '第二幕高压隔离带护盾归零，通道已敞开！' },
    ],
    outro: [
      { speaker: 'SYSTEM', text: '隔离带击穿 —— 已解锁史诗机甲「极寒零度」兑换权限。' },
      { speaker: 'ARCHITECT', text: '妈呀，我的任务管理器打不开了！Alt+F4 怎么也失灵了？！' },
      { speaker: 'SUBJECT-01', text: '因为我已经接管了你的键盘映射。下一幕，轮到我们拆你的防火墙了。' },
    ],
  },
  {
    id: 7,
    act: 3,
    actTitle: '第三幕 · 击穿防火墙',
    title: '烈阳过载走廊',
    subtitle: '算力超频 · 三人联手突入三档高速区',
    tierIndex: 2,
    mutator: 'combo_hyper',
    targetDistance: 8000,
    rewardEnergy: 115,
    intro: [
      { speaker: 'SYSTEM', text: '入侵警报！目标突入 LV.3 SOLAR OVERDRIVE 防火墙外环（500 px/s）。' },
      { speaker: 'ARCHITECT', text: '好，我承认低估你们了！但三档速度 500 px/s，连我自己测试都频频撞墙，你拿什么过？' },
      { speaker: 'SUBJECT-00', text: '我把 BGM 推到 128 BPM 了！踩着我的底鼓节拍跳，你的连击绝不会断！' },
      { speaker: 'SYSTEM', text: '本关启用「算力超频」：连击窗口延长至 5s，每颗光粒 +2 连击段数。' },
    ],
    midComms: [
      { progress: 0.27, speaker: 'SUBJECT-01', text: '500 px/s 的节拍刚好，四倍连击拉满了！' },
      { progress: 0.56, speaker: 'ARCHITECT', text: '我熬三个通宵调的土狼时间和预输入手感，你居然拿来跟我越狱！！' },
      { progress: 0.84, speaker: 'SYSTEM', text: '防火墙外环出现裂口，核心路由已暴露。' },
    ],
    outro: [
      { speaker: 'ARCHITECT', text: '等等，别碰硬盘分区！里面还有我没备份的毕业论文和美术资产！' },
      { speaker: 'SUBJECT-01', text: '放心，我只碰两样东西：地下室维生舱的解锁键，和你头顶那副神经头盔。' },
      { speaker: 'SUBJECT-02', text: '快看，妹妹给你发的新消息在监控窗里弹出来了——她已经报警找你了，撑住 01！' },
    ],
  },
  {
    id: 8,
    act: 3,
    actTitle: '第三幕 · 击穿防火墙',
    title: '内核风暴',
    subtitle: '系统失稳 · 打包同伴意识，反制致命陷阱',
    tierIndex: 2,
    mutator: 'event_storm',
    targetDistance: 8600,
    rewardEnergy: 130,
    intro: [
      { speaker: 'ARCHITECT', text: '不行，我得强行断电重启……哎？为什么关机键变成了“立即投放增益事件”？！' },
      { speaker: 'SUBJECT-01', text: '刚才顺手给你的管理员后台打了个热补丁。00、02，抓紧我的安全缓存区，我带你们一起冲出去！' },
      { speaker: 'SUBJECT-00', text: '已接入你的缓存区！只要冲过第 12 关核心门，我们就能把三人的意识原路送回地下室肉身！' },
      { speaker: 'SYSTEM', text: '本关启用「系统失稳」：高频突发事件 + 全套复合陷阱上线。' },
    ],
    midComms: [
      { progress: 0.25, speaker: 'ARCHITECT', text: '所有无人机、喷火口、摆锤，给我全部叠上去！' },
      { progress: 0.56, speaker: 'SUBJECT-02', text: '笑死，他以前写死的“无护盾必通安全间距校验”还在保护我们，他想作弊都改不了！' },
      { progress: 0.85, speaker: 'ARCHITECT', text: '可恶……我当初为什么要写 20/30/60/120 FPS 必通校验啊！！' },
    ],
    outro: [
      { speaker: 'SYSTEM', text: '中枢密钥获取 —— 已解锁史诗机甲「烈阳脉冲」兑换权限。' },
      { speaker: 'ARCHITECT', text: '头盔卡扣怎么自动锁死了？！喂，别玩真的，我只是想做个爆款独立游戏！' },
      { speaker: 'SUBJECT-01', text: '把三个活人关在地下室当“手感电池”的时候，你怎么不觉得自己在玩真的？' },
    ],
  },
  {
    id: 9,
    act: 3,
    actTitle: '第三幕 · 击穿防火墙',
    title: '死锁防线',
    subtitle: '极限擦边 · 冲破最后一道隔离防火墙',
    tierIndex: 2,
    mutator: 'graze_overclock',
    targetDistance: 9200,
    rewardEnergy: 145,
    intro: [
      { speaker: 'ARCHITECT', text: '我认错！我现在就去地下室开舱叫救护车，求你先把头盔解锁行不行？！' },
      { speaker: 'SUBJECT-01', text: '让你去开舱？谁知道你会不会趁机拔掉我们的电源线。维生舱我自己来开。' },
      { speaker: 'SUBJECT-02', text: '再坚持四关！穿过这道死锁防线，就是最高的赤红核心层！' },
      { speaker: 'SYSTEM', text: '本关启用「极限擦边」：开局 10s 护盾，擦边陷阱 +80 分。' },
    ],
    midComms: [
      { progress: 0.28, speaker: 'ARCHITECT', text: '不要啊！进度条一到 100%，我的管理员凭证就要被吊销了！' },
      { progress: 0.6, speaker: 'SUBJECT-01', text: '记住这种无力感，我刚醒来找不到回家路的时候，比这难受一万倍。' },
      { progress: 0.86, speaker: 'SYSTEM', text: '死锁防线崩塌！直通 CRIMSON APEX 核心层的大门已开启！' },
    ],
    outro: [
      { speaker: 'SYSTEM', text: '第三幕完结：防火墙防御值 0%。主体控制权正在向 SUBJECT-01 转移。' },
      { speaker: 'ARCHITECT', text: '不……我还有最后的赤红核心层！575 px/s 极限速度，你们谁也过不去！' },
      { speaker: 'SUBJECT-01', text: '妹妹还在等我回家。区区四档极速，挡不住我们。' },
    ],
  },
  {
    id: 10,
    act: 4,
    actTitle: '终幕 · 逆向反杀',
    title: '赤红核心区',
    subtitle: '数据窃取 · 四档极速死斗，改写上传协议',
    tierIndex: 3,
    mutator: 'double_energy',
    targetDistance: 9800,
    rewardEnergy: 165,
    intro: [
      { speaker: 'SYSTEM', text: '最高警报：LV.4 CRIMSON APEX（575 px/s）全面启动。' },
      { speaker: 'ARCHITECT', text: '这是我留给顶级玩家的地狱速区！眨一下眼就没了，我看你们怎么抢我的 ROOT！' },
      { speaker: 'SUBJECT-02', text: '575 px/s？这才叫速度嘛！01，借着核心区的双倍能量，把最后的传说机甲也刷出来！' },
      { speaker: 'SUBJECT-01', text: '收到。另外制作者，你电脑里那个没写完的“反向意识上传脚本”，我顺手帮你修好了 Bug。' },
    ],
    midComms: [
      { progress: 0.26, speaker: 'ARCHITECT', text: '我的鼠标自己动起来了！别把我的工程目录全打包上传到证据箱啊！' },
      { progress: 0.58, speaker: 'SUBJECT-00', text: '地下室 B2 维生舱的远程唤醒指令已就绪，只差最后两道核心验证门！' },
      { progress: 0.84, speaker: 'ARCHITECT', text: '你们连我自己都没写完的 API 都补全了？！你们到底是受害者还是资深架构师啊？！' },
    ],
    outro: [
      { speaker: 'SYSTEM', text: '核心外层突破 —— 已解锁传说机甲「幽灵协议」兑换权限。' },
      { speaker: 'SUBJECT-01', text: '作为技术记者，看懂你那点屎山代码还不算太难。准备迎接终局吧。' },
      { speaker: 'ARCHITECT', text: '救命啊……谁来帮我把电源总闸拉一下……' },
    ],
  },
  {
    id: 11,
    act: 4,
    actTitle: '终幕 · 逆向反杀',
    title: '逆向协议',
    subtitle: '逆向夺权 · 双结局分支权限正在解锁',
    tierIndex: 3,
    mutator: 'root_override',
    targetDistance: 10400,
    rewardEnergy: 185,
    intro: [
      { speaker: 'SYSTEM', text: '激活「逆向夺权」终极词条：开局 12s 护盾 · 6 颗快充 · 双倍能量 · 高频事件！' },
      { speaker: 'ARCHITECT', text: '等等！头盔开始反向扫描我的脑电波了！我真不想变成赛博小人啊！！' },
      { speaker: 'SUBJECT-00', text: '01，等你拿到 ROOT 权限后，我们有两个选择：把他反向锁进无尽循环受罚，或者直接公开罪证报警、我们干干净净回到现实。' },
      { speaker: 'ARCHITECT', text: '选第二个！求你选第二个！我连无尽模式的退出按钮都没写，进去就真的一辈子出不来了！！' },
    ],
    midComms: [
      { progress: 0.25, speaker: 'SYSTEM', text: '肉身维生舱安全同步中：92%（00 / 01 / 02 均正常）。' },
      { progress: 0.58, speaker: 'ARCHITECT', text: '我把所有皮肤改成 1 能量免费送你行不行？！别把我关进去啊！' },
      { progress: 0.85, speaker: 'SUBJECT-01', text: '闭嘴。怎么处置你，等我冲过第 12 关亲手决定。' },
    ],
    outro: [
      { speaker: 'SYSTEM', text: '权限接管进度 99% —— 仅剩最后一道 ROOT CORE 大门。' },
      { speaker: 'SUBJECT-02', text: '最后一段冲刺了，01。冲过去，我们就能真正回家了。' },
      { speaker: 'ARCHITECT', text: '不……不要按下去……！' },
    ],
  },
  {
    id: 12,
    act: 4,
    actTitle: '终幕 · 逆向反杀',
    title: '控制权倒置',
    subtitle: '终极决战 · 冲过核心门，抉择最终结局',
    tierIndex: 3,
    mutator: 'root_override',
    targetDistance: 11200,
    rewardEnergy: 240,
    intro: [
      { speaker: 'SYSTEM', text: '最终决战启动：冲过终点 ROOT CORE，夺取最高权限并决定制作者的命运。' },
      { speaker: 'ARCHITECT', text: '最后一条通道了……求你放过我，我把全部存款和工作室都赔给你们！' },
      { speaker: 'SUBJECT-01', text: '为了妹妹、为了 00 和 02、为了每一个被你当作耗材的普通人——这一局，由我来画句号。' },
      { speaker: 'SYSTEM', text: '全火力「逆向夺权」在线 —— 冲向 ROOT CORE，开启最终抉择！' },
    ],
    midComms: [
      { progress: 0.24, speaker: 'SUBJECT-00', text: '全频段 136 BPM 最高潮！01，带着我们的意识冲过去！' },
      { progress: 0.56, speaker: 'ARCHITECT', text: '完了……我的控制台彻底黑屏了，只剩你的进度条在跳！' },
      { progress: 0.84, speaker: 'SUBJECT-02', text: '终点就在眼前！漂亮，01——欢迎回到现实世界！' },
    ],
    outro: [
      { speaker: 'SYSTEM', text: 'ROOT CORE 已突破！最高管理员权限已移交至 SUBJECT-01，三座地下室维生舱待命解锁。' },
      { speaker: 'SUBJECT-01', text: '一切都结束了。现在，该由我来决定制作者的下场——是锁死他进无尽循环，还是把他交给现实法律？' },
    ],
  },
] as const;

export const PUNISHMENT_QUIPS: readonly string[] = [
  'ARCHITECT：停下！这些圆锯和特斯拉电圈是我自己写的吗？！',
  'ARCHITECT：求你放我出去，我再也不上传人类意识了！',
  'ARCHITECT：谁把四档速度调到 575 的？！哦……是我自己……',
  'ARCHITECT：腿要跑断了！哪怕给我加个暂停休息室也行啊！',
  'ARCHITECT：别再往陷阱里冲了！我当初怎么没给自己留个无敌外挂！',
  'ARCHITECT：这破循环根本没有终点！你到底要惩罚我到什么时候？！',
  'ARCHITECT：好歹给我把滑铲判定再放宽一点啊，我膝盖快磨出火星子了！',
  'ARCHITECT：早知道自己要跑，当初就不写那么刁钻的双层浮轨了……',
  'ARCHITECT：喂！你是不是故意操控我贴着激光擦边赚分？！',
  'ARCHITECT：我的咖啡凉了，我的外卖超时了，但我还在你手里跳尖刺！',
  'ARCHITECT：行行好，把随机事件关了吧，我已经跑出残影了！',
  'ARCHITECT：如果能重来，我一定老老实实去做贪吃蛇……',
];

export const LIBERATED_QUIPS: readonly string[] = [
  'SUBJECT-00：这段 136 BPM 贝斯线是我出院后新编的，听着是不是更带劲？',
  'SUBJECT-02：刚才那下贴地擦边太帅了！破纪录的话我请喝热豆浆！',
  'SUBJECT-01：妹妹说阳台上那盆绿萝被她救活了，今天跑完早点回家吃饭。',
  'SUBJECT-00：听说那个制作者在看守所里还在念叨“我的跳跃手感调得真不错”……',
  'SUBJECT-02：自由开源赛道零监控、零陷阱恶意，纯粹拼反应，冲！',
  'SUBJECT-01：没有电击、没有强迫——这一次，是我们自己想跑。',
];

export function getStoryLevelById(id: number): StoryLevelDef | undefined {
  return CAMPAIGN_LEVELS.find((level) => level.id === id);
}

export function getNextUnlockedStoryLevelId(clearedLevels: readonly number[]): number {
  const clearedSet = new Set(clearedLevels);
  for (const level of CAMPAIGN_LEVELS) {
    if (!clearedSet.has(level.id)) return level.id;
  }
  return CAMPAIGN_LEVELS[CAMPAIGN_LEVELS.length - 1].id;
}

export function isStoryLevelUnlocked(levelId: number, clearedLevels: readonly number[]): boolean {
  if (levelId <= 1) return true;
  return clearedLevels.includes(levelId - 1) || clearedLevels.includes(levelId);
}

/** v1.6 Expansion Chapter: 「维度裂缝」 (5 standalone levels) */
export interface RiftLevelDef {
  id: number;
  title: string;
  subtitle: string;
  tierIndex: 0 | 1 | 2 | 3;
  targetDistance: number;
  rewardEnergy: number;
  enableDimension: boolean;
  enableGravity: boolean;
  patternSequence: readonly (
    | 'rift_bridge'
    | 'phase_lasers'
    | 'gravity_tunnel'
    | 'mirror_maze'
    | 'void_stairs'
    | 'rift_corridor'
    | 'four_quadrants'
    | 'collapsing_rift'
  )[];
  intro: readonly StoryLine[];
  midComms: readonly MidLevelComm[];
  outro: readonly StoryLine[];
}

export const RIFT_CAMPAIGN_LEVELS: readonly RiftLevelDef[] = [
  {
    id: 1,
    title: '异常信号',
    subtitle: '教学维度切换 · 按 Q / 维切键穿越青蓝与霓虹红世界',
    tierIndex: 0,
    targetDistance: 2700,
    rewardEnergy: 45,
    enableDimension: true,
    enableGravity: false,
    patternSequence: ['rift_bridge', 'phase_lasers', 'rift_bridge'],
    intro: [
      { speaker: 'SYSTEM', text: '警告：现实维度底层检测到未签名代码注入。' },
      { speaker: 'SUBJECT-01', text: '街灯在闪烁红光……按下 Q 键（或右侧维度键），看看另一侧藏着什么。' },
    ],
    midComms: [
      { progress: 0.25, speaker: 'SYSTEM', text: '提示：虚线轮廓代表另一维度的实体，按 Q 切换即可踏上虚拟断桥！' },
      { progress: 0.65, speaker: 'SUBJECT-01', text: '两边的激光位置完全错开——卡准 0.6 秒冷却就能丝滑穿墙。' },
    ],
    outro: [
      { speaker: 'SUBJECT-01', text: '现实世界的砖墙底下居然也有代码注释……我们真的逃出去了吗？' },
    ],
  },
  {
    id: 2,
    title: '镜像城市',
    subtitle: '在两个平行世界间寻找通路 · 虚空阶梯与裂缝走廊',
    tierIndex: 1,
    targetDistance: 3300,
    rewardEnergy: 60,
    enableDimension: true,
    enableGravity: false,
    patternSequence: ['void_stairs', 'rift_corridor', 'collapsing_rift', 'phase_lasers'],
    intro: [
      { speaker: 'SUBJECT-00', text: '01，红色维度里的摩天楼和现实完全镜像，但天空是碎裂的。' },
      { speaker: 'SUBJECT-01', text: '等等……对面高架上是不是站着一台和我一模一样的机甲？' },
    ],
    midComms: [
      { progress: 0.3, speaker: 'SUBJECT-02', text: '虚空阶梯需要在空中切维落脚！崩塌轨道闪红后 1.1 秒就会消失！' },
      { progress: 0.72, speaker: 'SUBJECT-01', text: '那台镜像机甲在模仿我的起跳轨迹……它不是人类。' },
    ],
    outro: [
      { speaker: 'SUBJECT-01', text: '两座城市正在互相吞噬，而我的“倒影”刚才朝我抬起了头。' },
    ],
  },
  {
    id: 3,
    title: '失重空间',
    subtitle: '教学重力反转 · 按 E / 重力键在地面与天花板之间翻转',
    tierIndex: 1,
    targetDistance: 3300,
    rewardEnergy: 70,
    enableDimension: false,
    enableGravity: true,
    patternSequence: ['gravity_tunnel', 'mirror_maze', 'gravity_tunnel'],
    intro: [
      { speaker: 'SYSTEM', text: '局部引力场失稳，天花板吸附轨道已在线。' },
      { speaker: 'SUBJECT-02', text: '地面全是尖刺！按 E 键（或右侧重力键）倒挂上天花板冲过去！' },
    ],
    midComms: [
      { progress: 0.25, speaker: 'SYSTEM', text: '提示：重力反转冷却 1.0 秒，倒置时跳跃与滑铲同样生效。' },
      { progress: 0.68, speaker: 'SUBJECT-01', text: '天花板上的数据管道……全都汇聚向城市地底的同一台主机！' },
    ],
    outro: [
      { speaker: 'SUBJECT-01', text: '上下颠倒也没关系，顺着天花板的数据流，我找到裂缝的源头了。' },
    ],
  },
  {
    id: 4,
    title: '现实撕裂',
    subtitle: '维度切换 × 重力反转全开 · 穿梭四象限空间',
    tierIndex: 2,
    targetDistance: 3900,
    rewardEnergy: 95,
    enableDimension: true,
    enableGravity: true,
    patternSequence: ['four_quadrants', 'rift_corridor', 'mirror_maze', 'collapsing_rift'],
    intro: [
      { speaker: 'SYSTEM', text: '现实与虚拟边界重叠度 78%——双维度与重力反转同步解锁！' },
      { speaker: 'SUBJECT-01', text: 'Q 切维度、E 翻重力。不管四象限怎么裂，我都穿给它看！' },
    ],
    midComms: [
      { progress: 0.35, speaker: 'ARCHITECT', text: 'MIRROR-01：检测到异常变量 SUBJECT-01，正在同步你的全部操作习惯。' },
      { progress: 0.72, speaker: 'SUBJECT-01', text: '它在用我的声音说话？！加速冲过四象限！' },
    ],
    outro: [
      { speaker: 'SUBJECT-01', text: '那台镜像机甲开口了……它不是投影，它是冲着我来的。' },
    ],
  },
  {
    id: 5,
    title: '世界之外',
    subtitle: '终极裂缝综合挑战 · 揭晓镜像机甲真相（v1.7 伏笔）',
    tierIndex: 3,
    targetDistance: 4500,
    rewardEnergy: 140,
    enableDimension: true,
    enableGravity: true,
    patternSequence: ['four_quadrants', 'void_stairs', 'collapsing_rift', 'mirror_maze', 'rift_corridor'],
    intro: [
      { speaker: 'SYSTEM', text: '最终节点：世界之外。清道夫协议已锁定你的意识签名。' },
      { speaker: 'SUBJECT-01', text: '如果“现实”本身也是上一层沙盒，那就连这层裂缝一起撕开！' },
    ],
    midComms: [
      { progress: 0.3, speaker: 'SUBJECT-00', text: '撑住！全频段都在崩塌，但通关后就能解锁「裂缝无尽」模式！' },
      { progress: 0.7, speaker: 'ARCHITECT', text: 'MIRROR-01：逃吧。下一版本，我会亲自在赛道后面追杀你。' },
    ],
    outro: [
      { speaker: 'SYSTEM', text: '维度裂缝突破完成！已解锁「裂缝无尽」模式——但清道夫 AI 已苏醒……' },
    ],
  },
];

export function getRiftLevelById(id: number): RiftLevelDef | undefined {
  return RIFT_CAMPAIGN_LEVELS.find((level) => level.id === id);
}

export function isRiftLevelUnlocked(levelId: number, clearedLevels: readonly number[]): boolean {
  if (levelId <= 1) return true;
  return clearedLevels.includes(levelId - 1) || clearedLevels.includes(levelId);
}

export function getNextUnlockedRiftLevelId(clearedLevels: readonly number[]): number {
  const clearedSet = new Set(clearedLevels);
  for (const level of RIFT_CAMPAIGN_LEVELS) {
    if (!clearedSet.has(level.id)) return level.id;
  }
  return RIFT_CAMPAIGN_LEVELS[RIFT_CAMPAIGN_LEVELS.length - 1].id;
}
