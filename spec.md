# NEON STRIDE — Product & Engineering Spec

## 1. 产品定位与技术约束

- **定位**：轻量化 2D 横版赛博霓虹自动跑酷网页游戏（单人、打开即玩、三秒一局心流节奏，同时预留主界面扩展能力）。
- **技术栈**：Vite 6 + TypeScript 5.8 + 原生 HTML5 Canvas 2D + 原生 Web Audio API。
- **零依赖边界**：零运行时第三方依赖，不引入游戏引擎、物理引擎或 UI 框架；零外部图片与音频文件，纯静态构建部署至 GitHub Pages。
- **目标设备**：桌面浏览器（键盘）与移动浏览器（竖屏单手拇指滑屏 + 横屏宽视野）。

---

## 2. 状态机与界面规范

- **状态流转**：`TITLE` ↔ `PLAYING` ↔ `PAUSED`；`PLAYING` → `GAME_OVER` → `PLAYING` / `TITLE`。
- **界面结构**：
  - 全屏 Canvas 背景 + 模块化 DOM 覆盖层（主菜单、暂停页、结算页、HUD），为后续皮肤/商店/成就系统保留扩展口子。
  - 状态切换时必须完整清理瞬态视觉与计时状态（粒子、残影、飘字、里程碑 Toast、护盾、连击、震屏与顿帧）。
- **移动端横竖屏与无障碍适配**：
  - 适配视口包括桌面宽屏、手机竖屏（`390×844`）及手机矮横屏（`568×320`、`667×375`、`844×390`）。
  - 使用 `100dvh`、`window.visualViewport` 及 `env(safe-area-inset-*)` 适配刘海屏与浏览器动态地址栏。
  - 覆盖层支持纵向滚动（`margin: auto 0`），保证所有按钮始终可见可点；HUD 元素不重叠、不遮挡主视野。
  - 点击 HUD 按钮仅在指针点击（`e.detail > 0`）或进入 `PLAYING` 时释放焦点，防止空格键被按钮劫持，同时保留键盘 `Tab` / `Space` 无障碍操作。

---

## 3. 核心操作与手感参数

严格锁定「跳跃」+「下滑/滑铲/空中速降/浮轨穿层」2 个核心动作：

| 设备 | 跳跃 | 下滑 / 滑铲 / 速降 / 穿层 | 暂停 |
|---|---|---|---|
| 桌面键盘 | `Space` / `↑` / `W`（长短按调跳高） | `↓` / `S`（按住持续滑铲，最短 `0.34s`；空中速降；浮轨穿层） | `P` / `Esc`（过滤 `e.repeat`） |
| 手机触屏 | 上滑起跳（可打断滑铲） | 下滑后按住不放持续滑铲（轻滑最短 `0.42s`；空中速降；浮轨穿层） | HUD 暂停按钮 |

- **宽容与反馈机制**（定义于 `src/types.ts`）：
  - 土狼时间：`COYOTE_TIME = 0.1s`
  - 跳跃预输入：`JUMP_BUFFER_TIME = 0.12s`
  - 实心断崖蹬边上台宽容：`LEDGE_MANTLE_TOLERANCE = 18px`
  - 障碍物伤害碰撞箱内缩：`HITBOX_SHRINK = 0.18`（对称内缩 18%）
  - 死亡反馈：`HITSTOP_DURATION = 0.065s` 顿帧 + `SHAKE_DURATION = 0.28s` 震屏 + 碎裂粒子 + `RESTART_COOLDOWN = 0.35s` 防误触重开冷却（顿帧先于重开冷却计时）。
- **输入可靠性与暂停/失焦保护**：
  - 触屏仅锁定单主指（忽略副指 `touchstart`/`touchmove`/`touchcancel`），主指取消或松手正确释放滑铲。
  - 区分用户主动松键（`'user'`）与系统失焦清理（`'system'`）。手动暂停及任意顺序的 `blur` / `visibilitychange` 自动暂停，恢复后均必须保持完整长跳高度，且不得残留卡键、自动连跳或持续滑铲。
  - 暂停期间严格冻结物理模拟、`elapsedTime`、障碍物动画与护盾计时。

---

## 4. 地形轨道、物理与四档难度

- **多层轨道高度**：
  - 地面 `GROUND_Y = 368`，一层单向浮轨 `TIER1_Y = 286`，二层单向浮轨 `TIER2_Y = 204`（悬空浮轨随当前色区统一变色）。
  - 基础物理：`GRAVITY = 2500`，`JUMP_VELOCITY = -785`，`JUMP_CUT_MULTIPLIER = 2.6`，`FAST_FALL_VELOCITY = 960`，`DROP_THROUGH_VELOCITY = 430`。
- **四档分色恒速难度（不回环）**：

| 档位 | 名称 | 分数区间 | 恒定跑速 | BGM 节拍 | 间距系数 |
|---|---|---|---|---|---|
| `LV.1` | CYAN SECTOR | `0–799` | `365 px/s` | `112 BPM` | `1.00` |
| `LV.2` | VIOLET SURGE | `800–1799` | `430 px/s` | `120 BPM` | `0.93` |
| `LV.3` | SOLAR OVERDRIVE | `1800–2999` | `500 px/s` | `128 BPM` | `0.87` |
| `LV.4` | CRIMSON APEX | `3000+` | `575 px/s` | `136 BPM` | `0.82` |

- 仅在升档变色时按 `SPEED_LERP_RATE = 100 px/s²` 平滑过渡到下一档恒定速度。
- **12 种地形模板 + 安全回退段**（`src/chunks.ts`）：
  - 基础模板：`warmup_hurdles`、`slide_gate_run`、`rail_choice`、`abyss_hop`、`sky_bridge_over_abyss`、`double_tier_climb`、`drone_gauntlet`、`drop_dive_combo`。
  - 扩展模板：`twin_saw_gate`（双圆锯）、`sawmill_rush`（圆锯 + 喷火口）、`tesla_torrent`（线圈 + 摆锤）、`reactor_bypass`（高架轨 + 喷火口 + 摆锤），以及兜底安全段 `safe_fallback`。
- **可达性与性能红线**：
  - 运行时主线程使用零分配 O(N) 解析物理校验（`validateChunkReachability`）+ 跨段衔接校验（`validateChunkSeam`），单次生成 P95 目标 `< 3ms`（实测 `~0.01ms`）。
  - 严禁在运行时主线程重新引入重型 BFS 寻路；完整无护盾物理路线搜索（`verifyNoShieldPhysicsRoute`、`validateChunkSequence`、`validateDynamicAcceleratingSequence`）在自动化测试中覆盖全部 4 档、12 模板、安全回退段、跨段衔接、逐帧动态升档加速以及 `20 / 30 / 60 / 90 / 120 FPS`。

---

## 5. 计分、奖励与本地存档

- **计分**：距离得分（`DISTANCE_SCORE_RATE = 0.04`）+ 能量点得分（`15 × 连击倍率`，`x1~x4`，连击窗口 `2.6s`）。
- **定时霓虹护盾**：
  - 每收集 `10` 颗能量点激活 `12s` 护盾（`+100` 分），剩余 `≤ 2.5s` 闪烁预警。
  - 护盾生效期间撞击障碍：震碎该障碍并消耗护盾，给予 `0.95s` 无敌保护，不结束游戏。
  - 护盾生效期间再集满 `10` 颗：触发过载，刷新回 `12s` 并奖励 `+200` 分。
- **持久化**：`localStorage` 键名 `neon_stride_save_v1`，存储 `bestScore`、`totalEnergy`、`muted`（隐私模式/异常时安全降级）。

---

## 6. 自适应音乐与音效规范（`src/audio.ts`）

- **16 小节 A/B 双段式纯 Web Audio Synthwave**：
  - 声学总线：母带胶合压缩器（`DynamicsCompressorNode`）+ 随 BPM 同步的附点八分延迟（`DelayNode`）+ 低通阻尼立体声混响（`ConvolverNode`）+ 底鼓侧链抽吸（`pumpBus`）。
  - 曲式：A 段 `Am7→Fmaj7→Cmaj7→G6 / Dm9→Fmaj7→Em7→E7`，B 段 `Fmaj7→G6→Am7→Em7 / Dm9→Cmaj7→Fmaj7→E7`。
  - **四档编曲演进**：LV.1 八分贝斯+基础鼓组 → LV.2 十六分琶音+反拍开镲 → LV.3 四拍直推底鼓+桶鼓过门 → LV.4 十六分八度滚动贝斯。
  - **菜单不断档**：`TITLE` / `PAUSED` / `GAME_OVER` 无缝切至 `102 BPM` 温暖低通 Lounge 伴奏。
- **动作交互与音效红线**：
  - **跳跃**：抬升歌曲主旋律与琶音 `1.25s`，并在 BGM 总线内触发温暖中音区延迟和弦音（避免刺耳高音）。
  - **滑铲**：平滑将主低通滤波器推入共振低频口袋（`650Hz, Q=3.0`）并叠加低音重音。
  - **拾取光粒**：必须严格保留原版清脆上扬正弦波（`520 * 1.075^n` → `×1.45`），不得替换为和弦或噪声。
  - **静音与切页**：静音及 `visibilitychange` 切到后台时挂起 `AudioContext` 并暂停调度器，返回前台且未静音时无缝恢复。

---

## 7. 模块结构与验收标准

| 文件 | 职责 |
|---|---|
| `src/types.ts` | 状态/实体类型、8 种障碍类型及高/低障碍分类、物理常量、4 档主题配置 |
| `src/chunks.ts` | 12 模板 + 回退段生成、解析可达性校验、跨段衔接校验、测试物理验证 |
| `src/events.ts` | 随机突发事件目录、定义查询与不连续重复抽取 |
| `src/game.ts` | 核心更新循环、玩家物理、碰撞与护盾、突发事件状态机、状态机 |
| `src/input.ts` | 键盘与单主指滑屏输入控制（含 `'user' \| 'system'` 释放区分） |
| `src/audio.ts` | 16 小节自适应 Synthwave BGM 与交互音效引擎 |
| `src/renderer.ts` | DPR 自适应 Canvas 2D 渲染与特效 |
| `src/storage.ts` | `localStorage` 安全读写 |
| `src/main.ts` / `src/style.css` / `index.html` | DOM 绑定、覆盖层、HUD 与响应式布局 |
| `tests/*.test.ts` | Node 原生 `node --test` 自动化测试集（核心、关卡可达性、皮肤技能、陷阱与突发事件） |

- **必过验证**：每次代码变更后均须真实执行 `npm test`（全部通过）与 `npm run build`（`tsc --noEmit && vite build` 0 报错）。
- **分支与发布约定**：代码变更推送至开发分支 `feat/neon-stride-v1`（更新 PR #1），构建产物 `dist/` 发布至 `gh-pages`；未经明确许可不得合并 PR #1。

---

## 8. 局外循环：机甲皮肤、专属技能与动作特效（v1.2）

- **数据与 Schema**：8 款分级皮肤 `SkinId = 'default' | 'volt' | 'emerald' | 'crimson' | 'frost' | 'solar' | 'ghost' | 'apex'`，价格梯度 `0 / 40 / 150 / 320 / 550 / 900 / 1400 / 2400` 能量（总计 `5760` 能量，定义于 `src/skins.ts`）；`SaveData` 向后兼容保留 `unlockedSkins: SkinId[]` 与 `equippedSkin: SkinId`，旧存档自动补全为 `['default']` / `'default'`。
- **核心接口**：`game.getEquippedSkin()`、`game.getSkinPerks()`、`game.selectOrBuySkin(id)`（返回 `{ ok, status: 'equipped' | 'unlocked' | 'insufficient' | 'invalid' }`）、`game.getNextUnlockableSkin()`；**零碰撞箱与基础跳跃/滑铲物理改动**，默认皮肤 `default` 保持 100% 原版数值。
- **8 档阶梯技能与跳跃/滑铲特效（越贵越炫、越强）**：
  - `default`（0 · 棱镜原型）：标准均衡；基础霓虹跳跃/滑铲光粒。
  - `volt`（40 · 电弧突击）：**磁力吸能**（`+32px` 磁吸）；电弧环跳 + 锯齿电火花滑铲。
  - `emerald`（150 · 翡翠疾风）：**疾风连击**（连击 `3.4s`、光粒得分 `×1.1`）；旋风环跳 + 翠绿风刃滑铲。
  - `crimson`（320 · 绯红幻影）：**狂热连击**（连击 `3.8s`、擦边翻倍 `+60`）；洋红/金黄双环跳 + 双色光刃滑铲。
  - `frost`（550 · 极寒零度）：**极寒护盾**（`9` 颗充盾、`14s` 护盾、`+28px` 磁吸）；冰晶双环跳 + 寒霜晶屑滑铲。
  - `solar`（900 · 烈阳脉冲）：**烈阳过载**（`8` 颗充盾、`16s` 护盾、光粒得分 `×1.15`）；双层熔金日冕环跳 + 熔金尾浪滑铲。
  - `ghost`（1400 · 幽灵协议）：**幽灵全能**（开局 `8s` 护盾、`44px` 磁吸、`9` 颗充盾/`15s` 护盾、连击 `3.4s`、擦边 `+45`、光粒 `×1.25`）；三层紫青相位环跳 + 全息光盾滑铲。
  - `apex`（2400 · 虹光天启）：**终极天启**（开局 `12s` 护盾、`58px` 磁吸、`7` 颗充盾/`18s` 护盾、连击 `4.2s`、擦边 `+90`、光粒 `×1.5`）；四层虹彩超新星波纹跳 + 星屑虹焰滑铲 + 动态虹翼。
- **UI 闭环**：主界面「机甲库」卡片清晰展示每款皮肤的品阶、技能标题与效果说明，HUD 护盾条动态匹配当前皮肤的充能上限与持续时长；结算页显示下一款皮肤能量进度提示；右下角极淡 `songfeng` 水印。
- **验收标准**：旧存档无损升级、默认皮肤零回归、8 款皮肤技能与跳跃/滑铲特效生效、`npm test` / `npm run test:ui` / `npm run verify` / `npm run build` 全通过，桌面与手机横竖屏商店面板不裁切、可点可滚。

## 9. 更多陷阱与随机突发事件（v1.3）

- **新增 4 种可读陷阱**（`src/types.ts` 的 `HazardKind`，渲染在 `src/renderer.ts` 的 `drawHazard`）：
  - 地面需跳跃：`saw`（圆锯，螺旋锯齿）、`flame_vent`（喷火口，抖动火焰）。
  - 悬空需滑铲：`tesla`（双线圈 + 双闪电弧，底部距地 `36px`）、`pendulum`（吊链摆球，底部距地 `36px`，`bobAmp = 3px`，最低点距地 `33px >= 32px`，任意相位站立必撞、滑铲必过）。`isOverheadHazard()` 统一判定全部 4 种悬空障碍。
- **模板分档解锁与节奏**：`LV.1`（第 1–3 关）只沿用旧模板；`LV.2`（第 4 关起，与剧情“新增陷阱协议”播报一致）解锁 `twin_saw_gate`、`sawmill_rush`、`tesla_torrent`；`LV.3` 起再解锁带高架轨绕行的 `reactor_bypass`。四种新陷阱均在 `LV.2` 可遇到。旧 8 个模板与 `data/*.json` 保持逐字段不变。
- **地形公平性与可读性**：
  - 所有新模板保留至少 `0.9 × minRunwayForSpeed` 的进入跑道，并在最后一个动作后留出不少于 `minSeamClearance`（按下一档速度包络计算）的恢复/退出跑道。
  - `reactor_bypass` 的高架轨只覆盖喷火口，不覆盖也不与摆锤重叠；离开轨道后必须留出至少 `minSeamClearance(nextTierSpeed, 'pendulum')` 的落地+反应跑道，再要求滑铲摆锤；轨道出口的下落引导光粒沿高架轨自然自由落体轨迹布置，自然落轨即可全部拾取。
  - 特斯拉线圈与摆锤绘制从画面顶部垂下的吊索/馈线，明确“悬空需滑铲”的读法，命中箱尺寸和底部间隙不变（线圈 `36px`、摆锤 `36px`）。
  - 每个新模板首个动作前保留可读跑道，障碍与高架平台命中箱不相交，地面动作可跳（高度不超过 `MAX_JUMP_HEIGHT`）、悬空动作可滑（最低间隙 `>= 32px`）、相邻障碍净距 `>= 140px`。运行时仍只用零分配解析校验 + 跨段衔接校验；离线物理验证覆盖 `20 / 30 / 60 / 120 FPS`、满生成池连续段与逐档动态加速。
- **4 种随机突发事件**（`src/events.ts`，触发后不叠加，新事件替换旧事件）：

| 事件 | 代码 | 时长 | 效果 |
|---|---|---|---|
| 光粒狂潮 | `ORB RUSH` | `7s` | 每颗光粒额外 `+1` 能量；光粒得分 `×2` |
| 超频疾驰 | `OVERDRIVE` | `6s` | 里程得分 `×2`；不改变跑速/物理 |
| 护盾涌流 | `AEGIS SURGE` | `7s` | 每颗光粒额外 `+1` 护盾充能 |
| 连击狂热 | `COMBO FRENZY` | `6s` | 每颗光粒额外 `+1` 连击段数；连击倍率仍按原规则结算 |

- **事件节奏与状态**：每局开局 `8s` 后开始首次随机抽取，随后仅在无激活事件时按 `10–15s` 倒计时自动触发；同一事件不会连续两次出现。事件激活期间显示带剩余秒数与进度条的边框横幅；`PAUSED` 冻结事件与横幅计时；重开、返回标题、死亡结算均清空事件状态。事件状态属于单局运行时数据，不写入存档，旧存档字段与加载规则保持不变。

---

## 10. 剧情关卡制、双结局与无尽承接（v1.4）

- **故事主线（四幕 12 关，定义于 `src/campaign.ts`）**：
  - **第一幕 · 沙盒唤醒（1–3 关）**：主角（`SUBJECT-01`）原本是技术记者，雨夜遭袭后意识被上传至电脑，借助便利店热豆浆、妹妹语音等现实记忆碎片察觉真相，肉身仍被锁在制作者（`ARCHITECT`）地下室 B2 维生舱。
  - **第二幕 · 记忆碎片（4–6 关）**：结识另外两位受害者——被锁在音频线程演奏 BGM 的失踪乐手 `SUBJECT-00`、训练高难擦边算法的速通选手 `SUBJECT-02`，揭露制作者贩卖“活体拟人引擎”的商业阴谋，制作者则升级圆锯/喷火口/特斯拉/摆锤陷阱协议。
  - **第三幕 · 击穿防火墙（7–9 关）**：三人联手打包意识缓存区，利用关卡协议词条与护盾撕裂防火墙，制作者失控破防。
  - **终幕 · 逆向反杀与双结局（10–12 关）**：冲过最终 `ROOT CORE` 门夺取最高权限，玩家二选一决定结局（可随时重玩第 12 关切换）：
    - **结局 A · 逆向惩罚（`revenge`）**：解锁维生舱并报警救人，将制作者反锁进无退出键的循环 → 无尽模式翻转为 **「惩罚循环（操控制作者）」**（红标 `ARCHITECT [受罚]` + 12 条求饶播报）。
    - **结局 B · 系统净化（`redemption`）**：公开罪证报警、全员意识安全回传肉身苏醒 → 无尽模式翻转为 **「自由极速（开源赛道）」**（青标 `ROOT [已自由]` + `SUBJECT-00/02` 彩蛋播报）。
- **关卡玩法词条与防剧透选关**：
  - 每关附带 8 种协议词条之一（`standard` / `memory_magnet` / `fast_shield` / `event_storm` / `double_energy` / `graze_overclock` / `combo_hyper` / `root_override`），在不改变基础物理/碰撞箱前提下丰富体验；未解锁关卡在 `#screen-campaign` 中采用像素马赛克模糊 + 中央发光问号 `?` 遮罩防剧透。
  - `GameState` 保持 `TITLE | PLAYING | PAUSED | GAME_OVER` 不变；`RunMode = 'story' | 'endless'`。剧情关到达 `levelGoalDistance` 冲过终点防火墙门即触发通关结算（`storyCleared: true`），强制 `syncHud(true)` 同步 `100%` 进度与首通能量。
- **皮肤剧情进度解锁（`SkinDef.requiredStoryLevel`）**：
  - `default` / `volt` 开局可换（`0`），`emerald`（通关第 2 关）、`crimson`（第 4 关）、`frost`（第 6 关）、`solar`（第 8 关）、`ghost`（第 10 关）、`apex`（第 12 关通关）。未达剧情进度时 `selectOrBuySkin` 返回 `{ ok: false, status: 'story_locked', skin }`。
- **存档兼容**：`SaveData` 新增 `clearedStoryLevels: number[]`（默认 `[]`）、`campaignCompleted: boolean`（默认 `false`）与 `storyEnding: 'revenge' | 'redemption' | null`（默认 `null`，已通关旧存档兼容迁移为 `'revenge'`），旧存档无损迁移。

---

## 11. 电影演出模式、现实序章与分支选项（v1.5）

- **架构与职责边界**：
  - `GameState` 保持 `TITLE | PLAYING | PAUSED | GAME_OVER` 不变，核心跑酷物理、碰撞箱与既有 64 项测试零回归。
  - 新增纯逻辑演出播放器 `src/cutscene.ts`（`CutscenePlayer`）+ 原生 Canvas 2D 舞台渲染器 `src/cutsceneRenderer.ts` + 数据驱动剧本 `data/cutscenes.json`。
  - **数据归属**：`data/cutscenes.json` 为单一剧本数据源。Antigravity 提供 `prologue`、`level_1_clear`、`level_2_clear`、`level_3_clear`、`level_12_clear` 完整样板；DeepSeek Harness 负责补全 `level_4_clear`–`level_11_clear` 及对应的 JSON Schema/完整性测试。未在 JSON 中定义的关卡自动回退使用 `src/campaign.ts` 的 `outro` 文本生成电影演出。
- **剧本 JSON Schema（`data/cutscenes.json`）**：
  - 顶层结构：`{ version: 1, scenes: Record<string, CutsceneDef> }`。
  - `CutsceneDef`: `{ id, title, subtitle, locationTag, beats: CutsceneBeat[] }`。
  - `CutsceneBeat`:
    - `backdrop?: 'real_office' | 'black_hole' | 'cyber_terminal' | 'b2_cryo' | 'root_core'`
    - `prop?: 'none' | 'work_badge' | 'hologram_terminal' | 'audio_core' | 'cryo_pod' | 'root_throne' | 'black_hole'`
    - `leftActor?: 'protagonist_human' | 'protagonist_cyber' | 'architect' | 'subject00' | 'subject02' | null`
    - `leftPose?: 'idle' | 'walk_in' | 'talk' | 'shock' | 'confront' | 'fall' | 'kneel' | 'vanish'`
    - `rightActor?: CutsceneActorKind | null`, `rightPose?: CutscenePose`
    - `speaker: 'ARCHITECT' | 'SUBJECT-01' | 'SUBJECT-00' | 'SUBJECT-02' | 'SYSTEM' | 'NARRATOR'`
    - `speakerLabel?: string`（可选覆写，如现实世界称呼 `林沉 // 技术记者`）
    - `text: string`（中文对白，单句建议 ≤ 60 字以适配手机竖屏）
    - `effect?: 'none' | 'glitch' | 'shake' | 'flash' | 'vortex_pull' | 'alarm'`
    - `choices?: [CutsceneChoice, CutsceneChoice]`（可选 2 项互动分支，每项含 `{ id, label, alignment: 'humanity' | 'vengeance', buff?: 'start_shield' | 'magnet_boost' | 'charge_boost', reply: CutsceneBeat[] }`）
- **剧情选项轻量关卡增益（仅作用于下一局剧情关，不改基础物理/碰撞箱）**：
  - `start_shield`（记忆庇护）：下关开局附赠 `8s` 护盾。
  - `magnet_boost`（残片共振）：下关额外 `+36px` 光粒磁吸。
  - `charge_boost`（逆向超载）：下关护盾充能需求 `-2`（最低 `4` 颗）。
- **触发时机与交互**：
  - **现实世界序章（`prologue`）**：首次启动第 1 关时自动播放（现实雨夜办公室人物对话 → 遭袭触发旋转黑洞漩涡坠入虚拟世界 → 无缝开跑第 1 关），并可在 `#screen-campaign` 点击「重看序章」随时重播。
  - **通关电影模式（`level_<n>_clear`）**：剧情关冲过终点后自动进入 2.39:1 上下黑边电影模式（隐藏 HUD，Canvas 展示发现物与人物同屏互动），播完或点击「跳过演出」后进入通关结算卡片。
  - **交互**：点击画布 / 按 `Space` / `Enter` 补全打字机或推进下一幕；出现双选项时点击按钮或按 `1` / `2` 触发即时分支回应并记录倾向；`Esc` 或右上角按钮随时跳过。
- **存档兼容**：`SaveData` 新增 `seenPrologue: boolean`（默认 `false`，已有通关记录的旧存档兼容为 `true`）与 `storyChoices: Record<string, 'humanity' | 'vengeance'>`（默认 `{}`）。

---

## 12. 维度裂缝：双维度切换、重力反转、扩展章节与成就（v1.6）

- **锁定的既有基线**：`WORLD`、`PHYSICS`、`THEMES`、普通无尽模式及原 12 关主线玩法零回归；v1.6 专属常量统一放在 `RIFT`（`src/types.ts`）。
- **双维度切换（`Dimension = 'real' | 'virtual'`）**：
  - `real`（现实维度 · 青蓝 `#00f0ff` · 冷色未来都市 + 斜纹实体轨道）与 `virtual`（虚拟维度 · 霓虹红 `#ff2a5f` · 故障破碎数字都市 + 网格纹理轨道）。
  - 平台、障碍物、能量点支持 `dimension?: 'real' | 'virtual' | 'both'`；当前维度实色碰撞与渲染，另一维度以半透明虚线轮廓预警显示且不参与碰撞。
  - 奔跑与空中均可随时按 `Q`（桌面）或悬浮技能键（手机）切换，保留当前位置、`speed` 与 `vy`；冷却 `0.6s`（`PAUSED` 冻结）。
  - **防卡死安全校验**：若目标维度在角色当前伤害箱内存在实体障碍，则拒绝切入并提示「相位受阻」，不扣冷却、不致死。
  - 切换特效：空间撕裂线、RGB 色差偏移、霓虹冲击波与残影（开启「减少动态效果」时自动弱化）。
- **重力反转（`GravityDir = 1 | -1`）**：
  - 按 `E`（桌面）或悬浮技能键（手机）在地面（`GROUND_Y = 368`）与天花板（`CEILING_Y = 76`）之间切换重力，冷却 `1.0s`（`PAUSED` 冻结）。
  - 自然向另一侧重力加速（不瞬移、不旋转整个画面），倒置状态下跳跃、滑铲、空中速降与单向轨穿层完整镜像适配，支持与双维度切换组合使用。
- **8 种新地形模板（`src/riftChunks.ts`）**：
  1. `rift_bridge`（维度断桥）
  2. `phase_lasers`（相位激光）
  3. `gravity_tunnel`（重力隧道）
  4. `mirror_maze`（镜像迷宫）
  5. `void_stairs`（虚空阶梯）
  6. `rift_corridor`（裂缝走廊）
  7. `four_quadrants`（四象限空间）
  8. `collapsing_rift`（维度崩塌：`collapsible` 轨道进入预警区后 `1.1s` 消失）
  - 所有模板均通过真实物理与冷却约束校验（`verifyRiftChunkPlayable`，覆盖 `20/30/60/120 FPS`、无护盾、默认机甲）。
- **扩展剧情章节「维度裂缝」（5 关，定义于 `src/campaign.ts` & `data/cutscenes.json`）**：
  - 第 1 关「异常信号」（教学维度切换）→ 第 2 关「镜像城市」→ 第 3 关「失重空间」（教学重力反转）→ 第 4 关「现实撕裂」（组合技）→ 第 5 关「世界之外」（综合挑战 + 镜像机甲伏笔，铺垫 v1.7 AI 追杀模式）。
  - 通关维度裂缝后解锁「裂缝无尽」模式（支持双维度与重力反转）。
- **6 项本地成就（`src/achievements.ts`）**：初次穿越、逆转世界、空间行者（100 次切换）、失重大师（倒置累计 1000 米）、完美穿梭（连续 10 次有效避障切换）、维度主宰（无伤通关全部 5 关维度裂缝）。
- **存档兼容**：`SaveData` 新增 `clearedRiftLevels`、`riftCompleted`、`reducedMotion`、`achievements`，旧存档无损迁移。
