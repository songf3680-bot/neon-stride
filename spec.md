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
- **8 种地形模板 + 安全回退段**（`src/chunks.ts`）：
  - `warmup_hurdles`、`slide_gate_run`、`rail_choice`、`abyss_hop`、`sky_bridge_over_abyss`、`double_tier_climb`、`drone_gauntlet`、`drop_dive_combo`，以及兜底安全段 `safe_fallback`。
- **可达性与性能红线**：
  - 运行时主线程使用零分配 O(N) 解析物理校验（`validateChunkReachability`）+ 跨段衔接校验（`validateChunkSeam`），单次生成 P95 目标 `< 3ms`（实测 `~0.01ms`）。
  - 严禁在运行时主线程重新引入重型 BFS 寻路；完整无护盾物理路线搜索（`verifyNoShieldPhysicsRoute`、`validateChunkSequence`、`validateDynamicAcceleratingSequence`）在自动化测试中覆盖全部 4 档、8 模板、安全回退段、跨段衔接、逐帧动态升档加速以及 `30 / 60 / 90 / 120 FPS`。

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
| `src/types.ts` | 状态/实体类型、物理常量、4 档主题配置 |
| `src/chunks.ts` | 8 模板 + 回退段生成、解析可达性校验、跨段衔接校验、测试物理验证 |
| `src/game.ts` | 核心更新循环、玩家物理、碰撞与护盾、状态机 |
| `src/input.ts` | 键盘与单主指滑屏输入控制（含 `'user' \| 'system'` 释放区分） |
| `src/audio.ts` | 16 小节自适应 Synthwave BGM 与交互音效引擎 |
| `src/renderer.ts` | DPR 自适应 Canvas 2D 渲染与特效 |
| `src/storage.ts` | `localStorage` 安全读写 |
| `src/main.ts` / `src/style.css` / `index.html` | DOM 绑定、覆盖层、HUD 与响应式布局 |
| `tests/core.test.ts` | Node 原生 `node --test` 自动化测试集（当前 13 项） |

- **必过验证**：每次代码变更后均须真实执行 `npm test`（全部通过）与 `npm run build`（`tsc --noEmit && vite build` 0 报错）。
- **分支与发布约定**：代码变更推送至开发分支 `feat/neon-stride-v1`（更新 PR #1），构建产物 `dist/` 发布至 `gh-pages`；未经明确许可不得合并 PR #1。

---

## 8. 局外循环：机甲皮肤与尾迹商店（v1.1）

- **数据与 Schema**：`SkinId = 'default' | 'volt' | 'crimson' | 'solar' | 'ghost'`（价格 `0 / 40 / 80 / 140 / 220` 能量，定义于 `src/skins.ts`）；`SaveData` 向后兼容新增 `unlockedSkins: SkinId[]` 与 `equippedSkin: SkinId`，旧存档自动补全为 `['default']` / `'default'`。
- **核心接口**：`game.getEquippedSkin()`、`game.selectOrBuySkin(id)`（返回 `{ ok, status: 'equipped' | 'unlocked' | 'insufficient' | 'invalid' }`）、`game.getNextUnlockableSkin()`；纯视觉外观与尾迹粒子，**零物理/碰撞箱改动**。
- **UI 闭环**：主界面新增「机甲库」入口（余额可解锁时显示提示点）与 `#screen-shop` 覆盖层，支持实时预览换装；结算页显示下一款皮肤能量进度提示；右下角极淡 `songfeng` 水印。
- **验收标准**：旧存档无损升级、扣费/装备/防重复扣费/非法 ID 单测全通过，`npm test` 与 `npm run build` 0 报错，桌面与手机横竖屏商店面板不裁切、可点可滚。
