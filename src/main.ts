import './style.css';
import { ACHIEVEMENTS, getAchievementProgressValue } from './achievements.ts';
import {
  CAMPAIGN_LEVELS,
  getNextUnlockedRiftLevelId,
  getNextUnlockedStoryLevelId,
  getRiftLevelById,
  getStoryLevelById,
  isRiftLevelUnlocked,
  isStoryLevelUnlocked,
  LEVEL_MUTATORS,
  RIFT_CAMPAIGN_LEVELS,
  STORY_ENDINGS,
  type StoryLine,
} from './campaign.ts';
import {
  CutscenePlayer,
  getLevelClearCutscene,
  getPrologueCutscene,
  getRiftClearCutscene,
  getRiftIntroCutscene,
  STORY_BUFF_META,
  type CutsceneDef,
} from './cutscene.ts';
import { NeonRunnerGame } from './game.ts';
import { InputController } from './input.ts';
import { NeonRenderer } from './renderer.ts';
import { SKINS } from './skins.ts';
import { PHYSICS, type GameState, type RunSummary, type SaveData, type SkinId, type StoryEnding } from './types.ts';

function byId<T extends HTMLElement>(id: string): T {
  const el = document.getElementById(id);
  if (!el) throw new Error(`Missing required element #${id}`);
  return el as T;
}

const appRoot = byId<HTMLDivElement>('app');
const canvas = byId<HTMLCanvasElement>('game-canvas');
const hud = byId<HTMLElement>('hud');
const hudScore = byId<HTMLSpanElement>('hud-score');
const hudTier = byId<HTMLSpanElement>('hud-tier');
const hudEnergy = byId<HTMLSpanElement>('hud-energy');
const hudBest = byId<HTMLSpanElement>('hud-best');
const hudShieldBox = byId<HTMLDivElement>('hud-shield-box');
const hudShieldLabel = byId<HTMLSpanElement>('hud-shield-label');
const hudShieldFill = byId<HTMLDivElement>('hud-shield-fill');
const hudCombo = byId<HTMLSpanElement>('hud-combo');
const hudStoryBox = byId<HTMLDivElement>('hud-story-box');
const hudStoryLabel = byId<HTMLSpanElement>('hud-story-label');
const hudStoryPct = byId<HTMLSpanElement>('hud-story-pct');
const hudStoryFill = byId<HTMLDivElement>('hud-story-fill');
const hudRiftBox = byId<HTMLDivElement>('hud-rift-box');
const hudDimLabel = byId<HTMLSpanElement>('hud-dim-label');
const hudGravLabel = byId<HTMLSpanElement>('hud-grav-label');
const hudDimFill = byId<HTMLDivElement>('hud-dim-fill');
const mobileSkillDock = byId<HTMLDivElement>('mobile-skill-dock');
const storyCommBar = byId<HTMLDivElement>('story-comm-bar');
const storyCommSpeaker = byId<HTMLSpanElement>('story-comm-speaker');
const storyCommText = byId<HTMLSpanElement>('story-comm-text');
const btnSkillDim = byId<HTMLButtonElement>('btn-skill-dim');
const btnSkillGrav = byId<HTMLButtonElement>('btn-skill-grav');
const ringDimProgress = document.getElementById('ring-dim-progress') as SVGCircleElement | null;
const ringGravProgress = document.getElementById('ring-grav-progress') as SVGCircleElement | null;
const milestoneToast = byId<HTMLDivElement>('milestone-toast');

const screenTitle = byId<HTMLElement>('screen-title');
const screenCampaign = byId<HTMLElement>('screen-campaign');
const screenBrief = byId<HTMLElement>('screen-brief');
const screenShop = byId<HTMLElement>('screen-shop');
const screenAchievements = byId<HTMLElement>('screen-achievements');
const screenPause = byId<HTMLElement>('screen-pause');
const screenGameOver = byId<HTMLElement>('screen-gameover');

const titleBadge = byId<HTMLElement>('title-badge');
const titleTagline = byId<HTMLElement>('title-tagline');
const titleStoryProgress = byId<HTMLElement>('title-story-progress');
const titleBest = byId<HTMLElement>('title-best');
const titleTotalEnergy = byId<HTMLElement>('title-total-energy');
const btnStart = byId<HTMLButtonElement>('btn-start');
const btnEndless = byId<HTMLButtonElement>('btn-endless');
const btnRiftEndless = byId<HTMLButtonElement>('btn-rift-endless');
const btnAchievements = byId<HTMLButtonElement>('btn-achievements');
const btnShop = byId<HTMLButtonElement>('btn-shop');
const shopBadge = byId<HTMLSpanElement>('shop-badge');
const btnTitleMute = byId<HTMLButtonElement>('btn-title-mute');
const btnVoiceToggle = byId<HTMLButtonElement>('btn-voice-toggle');
const btnReducedMotion = byId<HTMLButtonElement>('btn-reduced-motion');

const campaignProgress = byId<HTMLElement>('campaign-progress');
const campaignGrid = byId<HTMLDivElement>('campaign-grid');
const tabCampaignMain = byId<HTMLButtonElement>('tab-campaign-main');
const tabCampaignRift = byId<HTMLButtonElement>('tab-campaign-rift');
const btnCampaignContinue = byId<HTMLButtonElement>('btn-campaign-continue');
const btnCampaignPrologue = byId<HTMLButtonElement>('btn-campaign-prologue');
const btnCampaignBack = byId<HTMLButtonElement>('btn-campaign-back');

const achievementsCount = byId<HTMLElement>('achievements-count');
const achievementsGrid = byId<HTMLDivElement>('achievements-grid');
const btnAchievementsBack = byId<HTMLButtonElement>('btn-achievements-back');

const briefAct = byId<HTMLElement>('brief-act');
const briefTitle = byId<HTMLElement>('brief-title');
const briefSubtitle = byId<HTMLElement>('brief-subtitle');
const briefLines = byId<HTMLDivElement>('brief-lines');
const btnBriefGo = byId<HTMLButtonElement>('btn-brief-go');
const btnBriefBack = byId<HTMLButtonElement>('btn-brief-back');

const shopEnergy = byId<HTMLElement>('shop-energy');
const shopGrid = byId<HTMLDivElement>('shop-grid');
const shopFeedback = byId<HTMLParagraphElement>('shop-feedback');
const btnShopBack = byId<HTMLButtonElement>('btn-shop-back');

const btnHudMute = byId<HTMLButtonElement>('btn-hud-mute');
const btnHudPause = byId<HTMLButtonElement>('btn-hud-pause');
const btnResume = byId<HTMLButtonElement>('btn-resume');
const btnPauseRestart = byId<HTMLButtonElement>('btn-pause-restart');
const btnPauseMenu = byId<HTMLButtonElement>('btn-pause-menu');

const goNewBest = byId<HTMLDivElement>('gameover-new-best');
const goHeading = byId<HTMLElement>('gameover-heading');
const goStoryLog = byId<HTMLDivElement>('gameover-story-log');
const goEndingChoices = byId<HTMLDivElement>('gameover-ending-choices');
const btnEndingRevenge = byId<HTMLButtonElement>('btn-ending-revenge');
const btnEndingRedemption = byId<HTMLButtonElement>('btn-ending-redemption');
const goScore = byId<HTMLElement>('go-score');
const goEnergy = byId<HTMLElement>('go-energy');
const goBest = byId<HTMLElement>('go-best');
const goTotalEnergy = byId<HTMLElement>('go-total-energy');
const goSkinHint = byId<HTMLParagraphElement>('gameover-skin-hint');
const btnNextStory = byId<HTMLButtonElement>('btn-next-story');
const btnRestart = byId<HTMLButtonElement>('btn-restart');
const btnGameOverMenu = byId<HTMLButtonElement>('btn-gameover-menu');
const goRestartHint = byId<HTMLParagraphElement>('gameover-restart-hint');

const screenCinema = byId<HTMLElement>('screen-cinema');
const cinemaLocation = byId<HTMLElement>('cinema-location');
const cinemaProgress = byId<HTMLElement>('cinema-progress');
const cinemaSpeaker = byId<HTMLElement>('cinema-speaker');
const cinemaHint = byId<HTMLElement>('cinema-hint');
const cinemaText = byId<HTMLParagraphElement>('cinema-text');
const cinemaChoices = byId<HTMLDivElement>('cinema-choices');
const btnCinemaSkip = byId<HTMLButtonElement>('btn-cinema-skip');

let shopOpen = false;
let campaignOpen = false;
let achievementsOpen = false;
let campaignTab: 'main' | 'rift' = 'main';
let briefLevelId: number | null = null;
let briefMode: 'story' | 'rift' = 'story';
let seenRiftIntroInSession = false;
let lastSummary: RunSummary | null = null;
let shopFeedbackTimer: number | null = null;
let cinemaOnDone: (() => void) | null = null;
let cinemaRenderedChoicesBeatIdx = -1;
let lastSpokenCommKey = '';
const SKILL_RING_CIRCUMFERENCE = 2 * Math.PI * 19;

const cutscene = new CutscenePlayer({
  onComplete: () => {
    game.audio.stopSpeech();
    screenCinema.classList.add('hidden');
    cinemaChoices.classList.add('hidden');
    cinemaChoices.textContent = '';
    cinemaRenderedChoicesBeatIdx = -1;
    const cb = cinemaOnDone;
    cinemaOnDone = null;
    cb?.();
  },
  onChoice: ({ choiceId, alignment, buff }) => {
    game.audio.playMilestone();
    game.recordStoryChoice(choiceId, alignment, buff);
  },
  onBeatChange: (beat) => {
    cinemaRenderedChoicesBeatIdx = -1;
    game.audio.playUiClick();
    game.audio.speak(beat.speaker, beat.text, beat.speakerLabel);
    syncCinemaUI();
  },
});

function formatSpeakerBadge(speaker: string, customLabel?: string): { text: string; cls: string } {
  if (customLabel) {
    const cls =
      speaker === 'ARCHITECT'
        ? 'architect'
        : speaker === 'SUBJECT-00'
          ? 'subject00'
          : speaker === 'SUBJECT-02'
            ? 'subject02'
            : speaker === 'NARRATOR'
              ? 'narrator'
              : speaker === 'SYSTEM'
                ? 'system'
                : 'subject';
    return { text: customLabel, cls };
  }
  switch (speaker) {
    case 'ARCHITECT':
      return { text: 'ARCHITECT // 制作者', cls: 'architect' };
    case 'SUBJECT-00':
      return { text: 'SUBJECT-00 // 失踪乐手', cls: 'subject00' };
    case 'SUBJECT-02':
      return { text: 'SUBJECT-02 // 速通残影', cls: 'subject02' };
    case 'SUBJECT-01':
      return { text: 'SUBJECT-01 // 你', cls: 'subject' };
    case 'NARRATOR':
      return { text: 'SCENE // 实景', cls: 'narrator' };
    default:
      return { text: 'SYSTEM // 终端', cls: 'system' };
  }
}

function syncCinemaUI(): void {
  const scene = cutscene.getScene();
  const beat = cutscene.getCurrentBeat();
  if (!scene || !beat) return;

  const prog = cutscene.getProgress();
  cinemaLocation.textContent = scene.locationTag;
  cinemaProgress.textContent = `${prog.current} / ${prog.total}`;

  const badge = formatSpeakerBadge(beat.speaker, beat.speakerLabel);
  cinemaSpeaker.textContent = badge.text;
  cinemaSpeaker.className = `cinema-speaker ${badge.cls}`;
  cinemaText.textContent = cutscene.getDisplayedText();

  const waitingChoice = cutscene.isWaitingForChoice();
  cinemaHint.textContent = waitingChoice
    ? '请选择接下来的行动（按 1 / 2 或点击）'
    : cutscene.isTyping()
      ? '点击 / Space 补全字幕'
      : '点击 / Space 继续 ▸';

  if (waitingChoice && beat.choices) {
    if (cinemaRenderedChoicesBeatIdx !== prog.current) {
      cinemaRenderedChoicesBeatIdx = prog.current;
      cinemaChoices.textContent = '';
      beat.choices.forEach((opt, idx) => {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = `cinema-choice-btn ${opt.alignment}`;
        const label = document.createElement('span');
        label.textContent = `[${idx + 1}] ${opt.label}`;
        btn.append(label);
        if (opt.buff) {
          const meta = STORY_BUFF_META[opt.buff];
          const pill = document.createElement('span');
          pill.className = 'cinema-choice-buff';
          pill.style.setProperty('--buff-color', meta.color);
          pill.textContent = `下关增益：${meta.short}`;
          btn.append(pill);
        }
        btn.addEventListener('click', (e) => {
          e.stopPropagation();
          cutscene.choose(idx as 0 | 1);
          syncCinemaUI();
        });
        cinemaChoices.append(btn);
      });
    }
    cinemaChoices.classList.remove('hidden');
  } else {
    cinemaChoices.classList.add('hidden');
  }
}

function startCinema(scene: CutsceneDef, onDone: () => void): void {
  game.audio.unlock();
  game.audio.setBgmMode('menu');
  cinemaOnDone = onDone;
  cinemaRenderedChoicesBeatIdx = -1;
  screenTitle.classList.add('hidden');
  screenCampaign.classList.add('hidden');
  screenBrief.classList.add('hidden');
  screenShop.classList.add('hidden');
  screenPause.classList.add('hidden');
  screenGameOver.classList.add('hidden');
  hud.classList.add('hidden');
  screenCinema.classList.remove('hidden');
  cutscene.start(scene);
  syncCinemaUI();
}

function launchStoryLevelWithPrologue(levelId: number): void {
  if (briefMode === 'rift') {
    if (levelId === 1 && game.save.clearedRiftLevels.length === 0 && !seenRiftIntroInSession) {
      seenRiftIntroInSession = true;
      briefLevelId = null;
      campaignOpen = false;
      startCinema(getRiftIntroCutscene(), () => {
        game.startRiftLevel(1);
      });
      return;
    }
    game.startRiftLevel(levelId);
    return;
  }
  if (levelId === 1 && !game.save.seenPrologue) {
    briefLevelId = null;
    campaignOpen = false;
    startCinema(getPrologueCutscene(), () => {
      game.markPrologueSeen();
      game.startStoryLevel(1);
    });
    return;
  }
  game.startStoryLevel(levelId);
}

function isTitleModalOpen(): boolean {
  return shopOpen || campaignOpen || achievementsOpen || briefLevelId !== null;
}

function renderTerminalLines(container: HTMLElement, lines: readonly StoryLine[]): void {
  container.textContent = '';
  for (const line of lines) {
    const row = document.createElement('div');
    row.className = 'terminal-line';
    const speaker = document.createElement('span');
    speaker.className = `terminal-speaker ${
      line.speaker === 'ARCHITECT'
        ? 'architect'
        : line.speaker === 'SUBJECT-00'
          ? 'subject00'
          : line.speaker === 'SUBJECT-02'
            ? 'subject02'
            : line.speaker === 'SUBJECT-01'
              ? 'subject'
              : 'system'
    }`;
    speaker.textContent =
      line.speaker === 'ARCHITECT'
        ? 'ARCHITECT // 制作者'
        : line.speaker === 'SUBJECT-00'
          ? 'SUBJECT-00 // 失踪乐手'
          : line.speaker === 'SUBJECT-02'
            ? 'SUBJECT-02 // 速通残影'
            : line.speaker === 'SUBJECT-01'
              ? 'SUBJECT-01 // 你'
              : 'SYSTEM // 终端';
    const text = document.createElement('span');
    text.textContent = line.text;
    row.append(speaker, text);
    container.append(row);
  }
}

function clearShopFeedback(): void {
  if (shopFeedbackTimer !== null) {
    window.clearTimeout(shopFeedbackTimer);
    shopFeedbackTimer = null;
  }
  shopFeedback.textContent = '';
  shopFeedback.classList.remove('warn');
}

function setShopFeedback(message: string, warn = false): void {
  shopFeedback.textContent = message;
  shopFeedback.classList.toggle('warn', warn);
  if (shopFeedbackTimer !== null) {
    window.clearTimeout(shopFeedbackTimer);
  }
  shopFeedbackTimer = window.setTimeout(() => {
    clearShopFeedback();
  }, 2200);
}

function renderShopGrid(save: SaveData): void {
  const activeEl = document.activeElement;
  const focusedSkinId =
    activeEl instanceof HTMLElement && shopGrid.contains(activeEl)
      ? (activeEl.closest<HTMLElement>('.skin-card')?.dataset.skinId ?? null)
      : null;

  shopEnergy.textContent = String(save.totalEnergy);
  shopGrid.textContent = '';

  let focusTarget: HTMLButtonElement | null = null;

  for (const skin of SKINS) {
    const unlocked = save.unlockedSkins.includes(skin.id);
    const equipped = save.equippedSkin === skin.id;
    const storyReady = game.isSkinStoryUnlocked(skin);
    const affordable = !unlocked && storyReady && save.totalEnergy >= skin.cost;

    const card = document.createElement('button');
    card.type = 'button';
    card.className = 'skin-card';
    card.dataset.skinId = skin.id;
    if (equipped) card.classList.add('equipped');
    if (!unlocked) card.classList.add('locked');
    if (affordable) card.classList.add('affordable');

    const head = document.createElement('div');
    head.className = 'skin-card-head';

    const swatch = document.createElement('span');
    swatch.className = 'skin-swatch';
    swatch.style.setProperty('--swatch-primary', skin.primary ?? '#00f0ff');
    swatch.style.setProperty('--swatch-secondary', skin.secondary ?? '#3b82f6');
    swatch.style.setProperty('--swatch-fill', skin.bodyFill);

    const meta = document.createElement('div');
    meta.className = 'skin-meta';

    const name = document.createElement('span');
    name.className = 'skin-name';
    name.textContent = skin.name;

    const code = document.createElement('span');
    code.className = 'skin-code';
    code.textContent = `${skin.rarity} · ${skin.code}`;

    meta.append(name, code);
    head.append(swatch, meta);

    const skill = document.createElement('div');
    skill.className = 'skin-skill';
    skill.textContent = `★ ${skin.skillTitle}：${skin.skillDesc}`;

    const tag = document.createElement('span');
    tag.className = 'skin-tag';
    tag.textContent = skin.tag;

    const status = document.createElement('span');
    status.className = 'skin-status';
    if (equipped) {
      status.textContent = '已装备';
    } else if (unlocked) {
      status.textContent = '点击装备';
    } else if (!storyReady) {
      status.textContent = `🔒 通关第 ${skin.requiredStoryLevel} 关解锁 · ⚡ ${skin.cost}`;
    } else {
      status.textContent = `⚡ ${skin.cost} 解锁`;
    }

    card.append(head, skill, tag, status);
    card.addEventListener('click', () => handleSkinSelect(skin.id));
    shopGrid.append(card);

    if (focusedSkinId && skin.id === focusedSkinId) {
      focusTarget = card;
    }
  }

  if (focusTarget) {
    focusTarget.focus({ preventScroll: true });
  }
}

function updateGameOverSkinHint(summary?: RunSummary): void {
  const parts: string[] = [];
  if (summary && !summary.isNewBest && summary.bestScore > summary.score) {
    const gap = summary.bestScore - summary.score;
    if (gap <= 300) {
      parts.push(`距最高分仅差 ${gap} 分`);
    }
  }
  const next = game.getNextUnlockableSkin();
  if (next) {
    const storyReady = game.isSkinStoryUnlocked(next);
    const diff = next.cost - game.save.totalEnergy;
    if (!storyReady) {
      parts.push(`通关第 ${next.requiredStoryLevel} 关解锁「${next.name}」兑换`);
    } else if (diff <= 0) {
      parts.push(`⚡ 能量已足够解锁「${next.name}」`);
    } else {
      parts.push(`再攒 ${diff} 能量可解锁「${next.name}」`);
    }
  }
  if (parts.length === 0) {
    goSkinHint.classList.add('hidden');
    return;
  }
  goSkinHint.classList.remove('hidden');
  goSkinHint.textContent = parts.join(' · ');
}

function syncTitleOverlays(): void {
  const inTitle = game.state === 'TITLE';
  screenShop.classList.toggle('hidden', !inTitle || !shopOpen);
  screenCampaign.classList.toggle('hidden', !inTitle || !campaignOpen);
  screenAchievements.classList.toggle('hidden', !inTitle || !achievementsOpen);
  screenBrief.classList.toggle('hidden', !inTitle || briefLevelId === null);
  screenTitle.classList.toggle('hidden', !inTitle || isTitleModalOpen());
}

function renderAchievementsGrid(save: SaveData): void {
  const unlockedSet = new Set(save.achievements.unlocked);
  achievementsCount.textContent = `${unlockedSet.size}/${ACHIEVEMENTS.length}`;
  achievementsGrid.textContent = '';

  for (const def of ACHIEVEMENTS) {
    const unlocked = unlockedSet.has(def.id);
    const val = getAchievementProgressValue(def, save.achievements);
    const pct = Math.min(100, Math.round((val / def.target) * 100));

    const card = document.createElement('div');
    card.className = `achievement-card${unlocked ? ' unlocked' : ''}`;

    const head = document.createElement('div');
    head.className = 'achievement-head';
    const title = document.createElement('span');
    title.textContent = unlocked ? `★ ${def.title}` : def.title;
    const prog = document.createElement('span');
    prog.textContent = unlocked ? '已解锁' : `${val}/${def.target}${def.unit}`;
    head.append(title, prog);

    const desc = document.createElement('span');
    desc.className = 'achievement-desc';
    desc.textContent = def.desc;

    const bar = document.createElement('div');
    bar.className = 'achievement-bar';
    const fill = document.createElement('div');
    fill.className = 'achievement-bar-fill';
    fill.style.width = `${pct}%`;
    bar.append(fill);

    card.append(head, desc, bar);
    achievementsGrid.append(card);
  }
}

function openAchievements(): void {
  if (game.state !== 'TITLE') return;
  game.audio.unlock();
  game.audio.playUiClick();
  shopOpen = false;
  campaignOpen = false;
  briefLevelId = null;
  achievementsOpen = true;
  renderAchievementsGrid(game.save);
  syncTitleOverlays();
  screenAchievements.scrollTop = 0;
}

function closeAchievements(): void {
  if (!achievementsOpen) return;
  game.audio.playUiClick();
  achievementsOpen = false;
  syncTitleOverlays();
  screenTitle.scrollTop = 0;
}

function renderCampaignGrid(save: SaveData): void {
  tabCampaignMain.classList.toggle('active', campaignTab === 'main');
  tabCampaignMain.setAttribute('aria-selected', String(campaignTab === 'main'));
  tabCampaignRift.classList.toggle('active', campaignTab === 'rift');
  tabCampaignRift.setAttribute('aria-selected', String(campaignTab === 'rift'));

  campaignGrid.textContent = '';

  if (campaignTab === 'rift') {
    campaignProgress.textContent = `${save.clearedRiftLevels.length}/${RIFT_CAMPAIGN_LEVELS.length}`;
    const nextRiftId = getNextUnlockedRiftLevelId(save.clearedRiftLevels);
    btnCampaignContinue.textContent = save.riftCompleted
      ? '重温裂缝 · 第 5 关'
      : `继续裂缝第 ${nextRiftId} 关`;
    btnCampaignPrologue.textContent = '重看裂缝序章';

    for (const level of RIFT_CAMPAIGN_LEVELS) {
      const cleared = save.clearedRiftLevels.includes(level.id);
      const unlocked = isRiftLevelUnlocked(level.id, save.clearedRiftLevels);
      const card = document.createElement('button');
      card.type = 'button';
      card.className = 'level-card';
      card.dataset.levelId = `rift-${level.id}`;
      if (cleared) card.classList.add('cleared');
      if (level.id === nextRiftId && !cleared) card.classList.add('current');
      if (!unlocked) card.classList.add('level-locked');
      card.disabled = !unlocked;

      const body = document.createElement('div');
      body.className = unlocked ? 'level-card-body' : 'level-card-body level-card-blurred';

      const top = document.createElement('div');
      top.className = 'level-card-top';
      const actSpan = document.createElement('span');
      actSpan.textContent = `RIFT.${level.id}`;
      const stateSpan = document.createElement('span');
      stateSpan.textContent = cleared ? '已突破 ✓' : unlocked ? `LV.${level.tierIndex + 1}` : '???';
      top.append(actSpan, stateSpan);

      const title = document.createElement('span');
      title.className = 'level-card-title';
      title.textContent = unlocked ? level.title : '裂缝已封锁';

      const mod = document.createElement('span');
      mod.className = 'level-card-mutator';
      mod.style.setProperty('--mutator-color', level.enableGravity && level.enableDimension ? '#ff2a5f' : level.enableGravity ? '#d473ff' : '#00f0ff');
      mod.textContent = unlocked
        ? level.enableDimension && level.enableGravity
          ? '◆ 双维度 × 重力反转'
          : level.enableGravity
            ? '◆ 重力反转'
            : '◆ 双维度切换'
        : '◆ 未知维度';

      const sub = document.createElement('span');
      sub.className = 'level-card-sub';
      sub.textContent = unlocked ? level.subtitle : '通关前置裂缝节点以解锁';

      const foot = document.createElement('span');
      foot.className = 'level-card-foot';
      foot.textContent = unlocked
        ? cleared
          ? `复通 +${Math.max(10, Math.round(level.rewardEnergy * 0.25))} ⚡`
          : `首通 +${level.rewardEnergy} ⚡`
        : '⚡ ???';

      body.append(top, title, mod, sub, foot);
      card.append(body);

      if (!unlocked) {
        const mosaic = document.createElement('div');
        mosaic.className = 'level-mosaic-overlay';
        mosaic.setAttribute('aria-hidden', 'true');
        const q = document.createElement('span');
        q.className = 'level-mosaic-question';
        q.textContent = '?';
        const cap = document.createElement('span');
        cap.className = 'level-mosaic-caption';
        cap.textContent = `RIFT.${level.id} // 未解锁`;
        mosaic.append(q, cap);
        card.append(mosaic);
      }

      card.addEventListener('click', () => openRiftBriefing(level.id));
      campaignGrid.append(card);
    }
    return;
  }

  campaignProgress.textContent = `${save.clearedStoryLevels.length}/${CAMPAIGN_LEVELS.length}`;
  btnCampaignPrologue.textContent = '重看序章';
  const nextId = getNextUnlockedStoryLevelId(save.clearedStoryLevels);
  btnCampaignContinue.textContent = save.campaignCompleted
    ? '重温终章 · 第 12 关'
    : `继续第 ${nextId} 关`;

  for (const level of CAMPAIGN_LEVELS) {
    const cleared = save.clearedStoryLevels.includes(level.id);
    const unlocked = isStoryLevelUnlocked(level.id, save.clearedStoryLevels);
    const mutator = LEVEL_MUTATORS[level.mutator];
    const card = document.createElement('button');
    card.type = 'button';
    card.className = 'level-card';
    card.dataset.levelId = String(level.id);
    if (cleared) card.classList.add('cleared');
    if (level.id === nextId && !cleared) card.classList.add('current');
    if (!unlocked) card.classList.add('level-locked');
    card.disabled = !unlocked;

    const body = document.createElement('div');
    body.className = unlocked ? 'level-card-body' : 'level-card-body level-card-blurred';

    const top = document.createElement('div');
    top.className = 'level-card-top';
    const actSpan = document.createElement('span');
    actSpan.textContent = `CH.${level.id}`;
    const stateSpan = document.createElement('span');
    stateSpan.textContent = cleared ? '已突破 ✓' : unlocked ? `LV.${level.tierIndex + 1}` : '???';
    top.append(actSpan, stateSpan);

    const title = document.createElement('span');
    title.className = 'level-card-title';
    title.textContent = unlocked ? level.title : '数据已加密';

    const mod = document.createElement('span');
    mod.className = 'level-card-mutator';
    mod.style.setProperty('--mutator-color', mutator.color);
    mod.textContent = unlocked ? `◆ ${mutator.name}` : '◆ 未知协议';

    const sub = document.createElement('span');
    sub.className = 'level-card-sub';
    sub.textContent = unlocked ? level.subtitle : '通关前置剧情以破译本段加密记忆';

    const foot = document.createElement('span');
    foot.className = 'level-card-foot';
    foot.textContent = unlocked
      ? cleared
        ? `复通 +${Math.max(8, Math.round(level.rewardEnergy * 0.25))} ⚡`
        : `首通 +${level.rewardEnergy} ⚡`
      : '⚡ ???';

    body.append(top, title, mod, sub, foot);
    card.append(body);

    if (!unlocked) {
      const mosaic = document.createElement('div');
      mosaic.className = 'level-mosaic-overlay';
      mosaic.setAttribute('aria-hidden', 'true');
      const q = document.createElement('span');
      q.className = 'level-mosaic-question';
      q.textContent = '?';
      const cap = document.createElement('span');
      cap.className = 'level-mosaic-caption';
      cap.textContent = `CH.${level.id} // 未解锁`;
      mosaic.append(q, cap);
      card.append(mosaic);
    }

    card.addEventListener('click', () => openBriefing(level.id));
    campaignGrid.append(card);
  }
}

function openCampaign(): void {
  if (game.state !== 'TITLE') return;
  game.audio.unlock();
  game.audio.playUiClick();
  shopOpen = false;
  briefLevelId = null;
  campaignOpen = true;
  renderCampaignGrid(game.save);
  syncTitleOverlays();
  screenCampaign.scrollTop = 0;
}

function closeCampaign(): void {
  if (!campaignOpen) return;
  game.audio.playUiClick();
  campaignOpen = false;
  syncTitleOverlays();
  screenTitle.scrollTop = 0;
}

function openBriefing(levelId: number): void {
  const level = getStoryLevelById(levelId);
  if (!level) return;
  game.audio.unlock();
  game.audio.playUiClick();
  shopOpen = false;
  campaignOpen = false;
  achievementsOpen = false;
  briefMode = 'story';
  briefLevelId = level.id;
  const mutator = LEVEL_MUTATORS[level.mutator];
  briefAct.textContent = `${level.actTitle} · 第 ${level.id}/${CAMPAIGN_LEVELS.length} 关`;
  briefTitle.textContent = level.title;
  briefSubtitle.textContent = `◆ 关卡协议「${mutator.name}」：${mutator.desc} · 首通 +${level.rewardEnergy} ⚡`;
  renderTerminalLines(briefLines, level.intro);
  btnBriefGo.textContent = level.id === CAMPAIGN_LEVELS.length ? '启动终极反杀' : '开始突破';
  syncTitleOverlays();
  screenBrief.scrollTop = 0;
}

function openRiftBriefing(levelId: number): void {
  const level = getRiftLevelById(levelId);
  if (!level) return;
  game.audio.unlock();
  game.audio.playUiClick();
  shopOpen = false;
  campaignOpen = false;
  achievementsOpen = false;
  briefMode = 'rift';
  briefLevelId = level.id;
  briefAct.textContent = `v1.6 维度裂缝 · 第 ${level.id}/${RIFT_CAMPAIGN_LEVELS.length} 关`;
  briefTitle.textContent = level.title;
  briefSubtitle.textContent = `${level.subtitle} · 首通 +${level.rewardEnergy} ⚡`;
  renderTerminalLines(briefLines, level.intro);
  btnBriefGo.textContent = '进入维度裂缝';
  syncTitleOverlays();
  screenBrief.scrollTop = 0;
}

function closeBriefing(): void {
  if (briefLevelId === null) return;
  game.audio.playUiClick();
  briefLevelId = null;
  campaignOpen = true;
  renderCampaignGrid(game.save);
  syncTitleOverlays();
}

function openShop(): void {
  if (game.state !== 'TITLE') return;
  game.audio.unlock();
  game.audio.playUiClick();
  clearShopFeedback();
  campaignOpen = false;
  briefLevelId = null;
  shopOpen = true;
  syncTitleOverlays();
  screenShop.scrollTop = 0;
  renderShopGrid(game.save);
}

function closeShop(): void {
  if (!shopOpen) return;
  game.audio.playUiClick();
  clearShopFeedback();
  shopOpen = false;
  syncTitleOverlays();
  if (game.state === 'TITLE') {
    screenTitle.scrollTop = 0;
  }
}

function handleSkinSelect(skinId: SkinId): void {
  const wasEquipped = game.save.equippedSkin === skinId;
  const res = game.selectOrBuySkin(skinId);
  if (res.status === 'unlocked' && res.skin) {
    setShopFeedback(`已解锁并装备「${res.skin.name}」`);
  } else if (res.status === 'equipped' && res.skin) {
    setShopFeedback(wasEquipped ? `当前已装备「${res.skin.name}」` : `已切换为「${res.skin.name}」`);
  } else if (res.status === 'story_locked' && res.skin) {
    const need = Math.max(0, res.skin.cost - game.save.totalEnergy);
    const suffix = need > 0 ? `（能量不足，还差 ${need} 能量）` : '（能量已够，推关即可兑换）';
    setShopFeedback(`需通关剧情第 ${res.skin.requiredStoryLevel} 关解锁「${res.skin.name}」${suffix}`, true);
  } else if (res.status === 'insufficient' && res.skin) {
    const need = res.skin.cost - game.save.totalEnergy;
    setShopFeedback(`能量不足，还差 ${need} 能量解锁「${res.skin.name}」`, true);
  }
}

function formatScore(n: number): string {
  return String(Math.max(0, Math.floor(n))).padStart(5, '0');
}

function updateSaveUI(save: SaveData): void {
  titleStoryProgress.textContent = `${save.clearedStoryLevels.length}/${CAMPAIGN_LEVELS.length}`;
  titleBest.textContent = formatScore(save.bestScore);
  titleTotalEnergy.textContent = String(save.totalEnergy);
  hudBest.textContent = formatScore(save.bestScore);
  btnTitleMute.textContent = save.muted ? '音效：关' : '音效：开';
  btnVoiceToggle.textContent = game.audio.isVoiceEnabled() ? '配音：开' : '配音：关';
  btnReducedMotion.textContent = save.reducedMotion ? '动效：减' : '动效：全';
  btnAchievements.textContent = `成就 ${save.achievements.unlocked.length}/${ACHIEVEMENTS.length}`;
  btnRiftEndless.classList.toggle('hidden', !save.riftCompleted);
  btnHudMute.textContent = save.muted ? '🔇' : '🔊';
  btnHudMute.setAttribute('aria-pressed', String(save.muted));
  shopBadge.classList.toggle('hidden', !game.hasAffordableSkin());

  if (save.campaignCompleted) {
    const endingDef = STORY_ENDINGS[save.storyEnding ?? 'revenge'];
    titleBadge.textContent = endingDef.badge;
    titleTagline.textContent = endingDef.endlessTagline;
    btnEndless.textContent = endingDef.endlessTitle;
    btnEndless.classList.toggle('btn-punish', endingDef.id === 'revenge');
    btnEndless.classList.toggle('btn-liberated', endingDef.id === 'redemption');
  } else {
    titleBadge.textContent = 'NEON STRIDE v1.6 // 维度裂缝';
    titleTagline.textContent = '双维度切换 × 重力反转 · 突破 12 关主线与 5 关「维度裂缝」';
    btnEndless.textContent = '无尽模式';
    btnEndless.classList.remove('btn-punish', 'btn-liberated');
  }

  if (shopOpen) {
    renderShopGrid(save);
  }
  if (campaignOpen) {
    renderCampaignGrid(save);
  }
  if (achievementsOpen) {
    renderAchievementsGrid(save);
  }
}

let toastTimer: number | null = null;
function hideMilestoneToast(): void {
  if (toastTimer !== null) {
    window.clearTimeout(toastTimer);
    toastTimer = null;
  }
  milestoneToast.classList.add('hidden');
}

function showMilestoneToast(title: string, color: string): void {
  milestoneToast.textContent = title;
  milestoneToast.style.borderColor = color;
  milestoneToast.style.color = color;
  milestoneToast.style.boxShadow = `0 0 24px ${color}66`;
  milestoneToast.classList.remove('hidden');
  milestoneToast.style.animation = 'none';
  void milestoneToast.offsetWidth;
  milestoneToast.style.animation = '';

  if (toastTimer !== null) window.clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => {
    milestoneToast.classList.add('hidden');
    toastTimer = null;
  }, 1900);
}

function blurFocusedButton(): void {
  const active = document.activeElement;
  if (active instanceof HTMLButtonElement) {
    active.blur();
  }
}

function applyEndingChoice(ending: StoryEnding): void {
  game.chooseStoryEnding(ending);
  const endingDef = STORY_ENDINGS[ending];
  goHeading.textContent = endingDef.title;
  renderTerminalLines(goStoryLog, endingDef.lines);
  goStoryLog.classList.remove('hidden');
  goEndingChoices.classList.add('hidden');
  btnNextStory.textContent = `进入${endingDef.endlessTitle}`;
  btnNextStory.classList.remove('hidden');
}

let previousScreenState: GameState = 'TITLE';
let gameOverDelayTimer: number | null = null;

function cancelGameOverDelay(): void {
  if (gameOverDelayTimer !== null) {
    window.clearTimeout(gameOverDelayTimer);
    gameOverDelayTimer = null;
  }
}

function syncScreens(state: GameState, summary?: RunSummary): void {
  cancelGameOverDelay();
  if (state !== 'TITLE') {
    shopOpen = false;
    campaignOpen = false;
    achievementsOpen = false;
    briefLevelId = null;
    clearShopFeedback();
  }
  syncTitleOverlays();
  screenPause.classList.toggle('hidden', state !== 'PAUSED');

  const isStoryClearCinema = Boolean(
    state === 'GAME_OVER' &&
      summary &&
      ((summary.mode === 'story' && summary.storyCleared && summary.storyLevelId) ||
        (summary.mode === 'rift' && summary.riftCleared && summary.riftLevelId)),
  );
  const isCrashRagdoll = Boolean(
    state === 'GAME_OVER' && (!summary || (!summary.storyCleared && !summary.riftCleared)),
  );

  if (state !== 'GAME_OVER') {
    screenGameOver.classList.add('hidden');
  } else if (isStoryClearCinema) {
    screenGameOver.classList.add('hidden');
  } else if (isCrashRagdoll) {
    // Brief window so the player sees the ragdoll impact tumble before the Game Over panel appears.
    screenGameOver.classList.add('hidden');
    gameOverDelayTimer = window.setTimeout(() => {
      gameOverDelayTimer = null;
      if (game.state === 'GAME_OVER' && !cutscene.isActive()) {
        screenGameOver.classList.remove('hidden');
        screenGameOver.scrollTop = 0;
      }
    }, 520);
  } else {
    screenGameOver.classList.remove('hidden');
  }

  hud.classList.toggle('hidden', state === 'TITLE' || isStoryClearCinema);
  if (state !== 'PLAYING') {
    mobileSkillDock.classList.add('hidden');
    storyCommBar.classList.add('hidden');
    if (state !== 'PAUSED') {
      lastSpokenCommKey = '';
    }
  } else if (previousScreenState !== 'PAUSED' || game.runTime === 0) {
    lastSpokenCommKey = '';
  }

  // Clear stale milestone banners when returning to menu, dying, or starting a fresh run.
  if (state === 'TITLE' || state === 'GAME_OVER' || (state === 'PLAYING' && previousScreenState !== 'PAUSED')) {
    hideMilestoneToast();
  }

  // When entering gameplay, release focus from menu/HUD buttons so Space immediately jumps.
  if (state === 'PLAYING') {
    blurFocusedButton();
  }

  // Reset overlay scroll position to top whenever a menu becomes visible.
  if (state === 'TITLE') screenTitle.scrollTop = 0;
  if (state === 'PAUSED') screenPause.scrollTop = 0;
  if (state === 'GAME_OVER') screenGameOver.scrollTop = 0;

  if (state === 'GAME_OVER' && summary) {
    lastSummary = summary;
    goNewBest.classList.toggle('hidden', !summary.isNewBest);
    goScore.textContent = String(summary.score);
    goEnergy.textContent = `+${summary.energy}`;
    goBest.textContent = formatScore(summary.bestScore);
    goTotalEnergy.textContent = String(summary.totalEnergy);
    updateGameOverSkinHint(summary);

    const storyLevel = summary.storyLevelId ? getStoryLevelById(summary.storyLevelId) : undefined;
    const riftLevel = summary.riftLevelId ? getRiftLevelById(summary.riftLevelId) : undefined;
    if (summary.mode === 'rift' && summary.riftCleared && riftLevel) {
      const isFinalRift = riftLevel.id === RIFT_CAMPAIGN_LEVELS.length;
      goHeading.textContent = isFinalRift
        ? '维度裂缝 · 全部突破'
        : `裂缝第 ${riftLevel.id} 关 · 突破成功${summary.riftNoHit ? '（无伤）' : ''}`;
      renderTerminalLines(goStoryLog, riftLevel.outro);
      goStoryLog.classList.remove('hidden');
      goEndingChoices.classList.add('hidden');
      btnNextStory.classList.remove('hidden');
      btnNextStory.textContent = isFinalRift ? '进入裂缝无尽模式' : `下一关 · 裂缝第 ${riftLevel.id + 1} 关`;
      btnRestart.textContent = '重玩本关';
      goRestartHint.classList.add('hidden');

      startCinema(getRiftClearCutscene(riftLevel.id), () => {
        if (game.state === 'GAME_OVER') {
          screenGameOver.classList.remove('hidden');
          screenGameOver.scrollTop = 0;
        }
      });
    } else if (summary.mode === 'story' && summary.storyCleared && storyLevel) {
      const isFinal = storyLevel.id === CAMPAIGN_LEVELS.length;
      goHeading.textContent = isFinal ? 'ROOT CORE // 最终抉择' : `第 ${storyLevel.id} 关 · 突破成功`;
      renderTerminalLines(goStoryLog, storyLevel.outro);
      goStoryLog.classList.remove('hidden');
      if (isFinal) {
        goEndingChoices.classList.remove('hidden');
        btnNextStory.classList.add('hidden');
      } else {
        goEndingChoices.classList.add('hidden');
        btnNextStory.classList.remove('hidden');
        btnNextStory.textContent = `下一关 · 第 ${storyLevel.id + 1} 关`;
      }
      btnRestart.textContent = '重玩本关';
      goRestartHint.classList.add('hidden');

      startCinema(getLevelClearCutscene(storyLevel.id), () => {
        if (game.state === 'GAME_OVER') {
          screenGameOver.classList.remove('hidden');
          screenGameOver.scrollTop = 0;
        }
      });
    } else {
      goHeading.textContent = summary.mode === 'story' && storyLevel ? `第 ${storyLevel.id} 关 · 信号中断` : 'SIGNAL LOST';
      goStoryLog.classList.add('hidden');
      goEndingChoices.classList.add('hidden');
      btnNextStory.classList.add('hidden');
      btnRestart.textContent = summary.mode === 'story' ? '重试本关' : '再来一局';
      goRestartHint.classList.remove('hidden');
    }
  }

  previousScreenState = state;
}

const renderer = new NeonRenderer(canvas);
const game = new NeonRunnerGame({
  onStateChange: syncScreens,
  onHudUpdate: ({
    score,
    energy,
    bestScore,
    shieldCharge,
    shieldChargeCost,
    shieldActive,
    shieldTimer,
    shieldDuration,
    comboMultiplier,
    difficultyTag,
    difficultyColor,
    mode,
    storyLevelId,
    storyProgress,
    punishmentLoop,
    liberatedLoop,
    riftLevelId,
    dimension,
    dimensionCooldown,
    dimensionCooldownMax,
    gravityDir,
    gravityCooldown,
    gravityCooldownMax,
    canDimensionSwitch,
    canGravityFlip,
  }) => {
    hudScore.textContent = formatScore(score);
    hudTier.textContent =
      mode === 'rift_endless'
        ? '裂缝无尽'
        : punishmentLoop
          ? '惩罚循环'
          : liberatedLoop
            ? '自由极速'
            : difficultyTag;
    hudTier.style.color =
      mode === 'rift_endless'
        ? dimension === 'virtual'
          ? '#ff2a5f'
          : '#00f0ff'
        : punishmentLoop
          ? '#ff4d79'
          : liberatedLoop
            ? '#7df9ff'
            : difficultyColor;
    hudEnergy.textContent = String(energy);
    hudBest.textContent = formatScore(bestScore);

    if (mode === 'story' && storyLevelId !== null) {
      hudStoryBox.classList.remove('hidden');
      const pct = Math.min(100, Math.round(storyProgress * 100));
      hudStoryLabel.textContent = `CH.${storyLevelId}/${CAMPAIGN_LEVELS.length}`;
      hudStoryPct.textContent = `${pct}%`;
      hudStoryFill.style.width = `${pct}%`;
    } else if (mode === 'rift' && riftLevelId !== null) {
      hudStoryBox.classList.remove('hidden');
      const pct = Math.min(100, Math.round(storyProgress * 100));
      hudStoryLabel.textContent = `RIFT.${riftLevelId}/${RIFT_CAMPAIGN_LEVELS.length}`;
      hudStoryPct.textContent = `${pct}%`;
      hudStoryFill.style.width = `${pct}%`;
    } else {
      hudStoryBox.classList.add('hidden');
    }

    const showRiftHud = canDimensionSwitch || canGravityFlip;
    hudRiftBox.classList.toggle('hidden', !showRiftHud);
    hudRiftBox.classList.toggle('virtual', dimension === 'virtual');
    if (showRiftHud) {
      hudDimLabel.textContent = canDimensionSwitch
        ? dimension === 'virtual'
          ? '虚拟维度(红)'
          : '现实维度(青)'
        : '引力通道';
      hudGravLabel.textContent = canGravityFlip ? (gravityDir === -1 ? '倒置重力' : '正常重力') : 'Q 切维';
      const cdRatio = canDimensionSwitch
        ? 1 - Math.min(1, dimensionCooldown / Math.max(0.01, dimensionCooldownMax))
        : 1 - Math.min(1, gravityCooldown / Math.max(0.01, gravityCooldownMax));
      hudDimFill.style.width = `${Math.round(cdRatio * 100)}%`;
    }

    const dockVisible = game.state === 'PLAYING' && showRiftHud && !cutscene.isActive();
    mobileSkillDock.classList.toggle('hidden', !dockVisible);
    btnSkillDim.classList.toggle('hidden', !canDimensionSwitch);
    btnSkillGrav.classList.toggle('hidden', !canGravityFlip);
    btnSkillDim.classList.toggle('virtual', dimension === 'virtual');
    btnSkillDim.classList.toggle('cooling', dimensionCooldown > 0);
    btnSkillGrav.classList.toggle('inverted', gravityDir === -1);
    btnSkillGrav.classList.toggle('cooling', gravityCooldown > 0);
    if (ringDimProgress) {
      const dimFrac = Math.min(1, dimensionCooldown / Math.max(0.01, dimensionCooldownMax));
      ringDimProgress.style.strokeDashoffset = String(SKILL_RING_CIRCUMFERENCE * dimFrac);
    }
    if (ringGravProgress) {
      const gravFrac = Math.min(1, gravityCooldown / Math.max(0.01, gravityCooldownMax));
      ringGravProgress.style.strokeDashoffset = String(SKILL_RING_CIRCUMFERENCE * gravFrac);
    }

    const isExpiring = shieldActive && shieldTimer <= PHYSICS.SHIELD_WARN_TIME;
    hudShieldBox.classList.toggle('active', shieldActive);
    hudShieldBox.classList.toggle('expiring', isExpiring);

    if (shieldActive) {
      const timePct = Math.max(0, Math.min(100, (shieldTimer / Math.max(1, shieldDuration)) * 100));
      hudShieldFill.style.width = `${timePct}%`;
      hudShieldLabel.textContent = `SHIELD ${shieldTimer.toFixed(1)}s`;
    } else {
      const chargePct = Math.min(100, (shieldCharge / Math.max(1, shieldChargeCost)) * 100);
      hudShieldFill.style.width = `${chargePct}%`;
      hudShieldLabel.textContent = `SHIELD ${shieldCharge}/${shieldChargeCost}`;
    }

    hudCombo.classList.toggle('hidden', comboMultiplier <= 1);
    if (comboMultiplier > 1) {
      hudCombo.textContent = `x${comboMultiplier}`;
    }
  },
  onMilestone: showMilestoneToast,
  onSaveChange: updateSaveUI,
});

updateSaveUI(game.save);
syncScreens(game.state);

function handleResize(): void {
  const viewW = renderer.resize();
  game.setVisibleWorldWidth(viewW);
}
handleResize();
window.addEventListener('resize', handleResize);
window.addEventListener('orientationchange', handleResize);
window.visualViewport?.addEventListener('resize', handleResize);

// Auto-pause and suspend audio cleanly when switching browser tabs.
document.addEventListener('visibilitychange', () => {
  game.audio.setTabHidden(document.hidden);
  if (document.hidden && game.state === 'PLAYING') {
    game.pause();
  }
  if (!document.hidden) {
    lastTime = performance.now();
  }
});

// Unlock / recover AudioContext on user gestures (also recovers iOS 'interrupted' state after phone/Siri return).
const unlockMenuAudio = (): void => {
  game.audio.unlock();
};
window.addEventListener('pointerdown', unlockMenuAudio);
window.addEventListener('touchstart', unlockMenuAudio, { passive: true });
window.addEventListener('keydown', unlockMenuAudio);

// Unified keyboard & mobile swipe controller
const input = new InputController(appRoot, {
  onJumpPress: (source) => {
    if (cutscene.isActive()) {
      if (source === 'touch') return;
      cutscene.advance();
      syncCinemaUI();
      return;
    }
    if (briefLevelId !== null) {
      const targetId = briefLevelId;
      launchStoryLevelWithPrologue(targetId);
      return;
    }
    if (isTitleModalOpen()) return;
    game.onJumpPress(source);
  },
  onJumpRelease: (reason) => game.onJumpRelease(reason),
  onDownPress: (source) => {
    if (cutscene.isActive()) return;
    if (isTitleModalOpen()) return;
    game.onDownPress(source);
  },
  onDownRelease: (reason) => game.onDownRelease(reason),
  onPauseToggle: () => {
    if (cutscene.isActive()) {
      cutscene.skip();
      return;
    }
    if (briefLevelId !== null) {
      closeBriefing();
      return;
    }
    if (achievementsOpen) {
      closeAchievements();
      return;
    }
    if (campaignOpen) {
      closeCampaign();
      return;
    }
    if (shopOpen) {
      closeShop();
      return;
    }
    game.togglePause();
  },
  onDimensionSwitch: () => {
    if (cutscene.isActive() || isTitleModalOpen()) return;
    game.onDimensionSwitch();
  },
  onGravityFlip: () => {
    if (cutscene.isActive() || isTitleModalOpen()) return;
    game.onGravityFlip();
  },
  onQuickConfirm: () => {
    if (cutscene.isActive()) {
      cutscene.advance();
      syncCinemaUI();
      return;
    }
    if (briefLevelId !== null) {
      const targetId = briefLevelId;
      launchStoryLevelWithPrologue(targetId);
      return;
    }
    if (isTitleModalOpen()) return;
    if (game.state === 'PLAYING') {
      game.onMobileTapSkill();
      return;
    }
    game.onQuickConfirm();
  },
  onHorizontalSwipe: () => {
    if (cutscene.isActive() || isTitleModalOpen()) return;
    if (game.state === 'PLAYING') {
      game.onMobileHorizontalSkill();
    }
  },
  onSystemInterrupt: () => {
    if (game.state === 'PLAYING') {
      game.pause();
    }
  },
});
game.setHeldStateProvider(() => input.getHeldState());

// Cinema Mode direct keyboard & click controls
window.addEventListener('keydown', (e) => {
  if (!cutscene.isActive()) return;
  if (e.key === '1' && cutscene.isWaitingForChoice()) {
    e.preventDefault();
    cutscene.choose(0);
    syncCinemaUI();
  } else if (e.key === '2' && cutscene.isWaitingForChoice()) {
    e.preventDefault();
    cutscene.choose(1);
    syncCinemaUI();
  }
});

screenCinema.addEventListener('click', (e) => {
  if (!cutscene.isActive()) return;
  const target = e.target as HTMLElement | null;
  if (target?.closest('button')) return;
  cutscene.advance();
  syncCinemaUI();
});

btnCinemaSkip.addEventListener('click', (e) => {
  e.stopPropagation();
  cutscene.skip();
});

// Mobile multi-touch skill buttons (stopPropagation prevents interfering with primary swipe finger)
const bindSkillButton = (btn: HTMLButtonElement, action: () => void): void => {
  btn.addEventListener(
    'touchstart',
    (e) => {
      e.preventDefault();
      e.stopPropagation();
      action();
    },
    { passive: false },
  );
  btn.addEventListener('click', (e) => {
    e.stopPropagation();
    action();
    btn.blur();
  });
};
bindSkillButton(btnSkillDim, () => game.onDimensionSwitch());
bindSkillButton(btnSkillGrav, () => game.onGravityFlip());

// Menu & HUD buttons
btnStart.addEventListener('click', () => openCampaign());
btnEndless.addEventListener('click', () => game.startRun());
btnRiftEndless.addEventListener('click', () => game.startRiftEndless());
btnAchievements.addEventListener('click', () => openAchievements());
btnAchievementsBack.addEventListener('click', () => closeAchievements());
btnReducedMotion.addEventListener('click', (e) => {
  game.toggleReducedMotion();
  if (e.detail > 0) btnReducedMotion.blur();
});
btnVoiceToggle.addEventListener('click', (e) => {
  const on = game.audio.toggleVoice();
  btnVoiceToggle.textContent = on ? '配音：开' : '配音：关';
  if (on) {
    game.audio.speak('SYSTEM', '语音播报已开启');
  }
  if (e.detail > 0) btnVoiceToggle.blur();
});
btnShop.addEventListener('click', () => openShop());
btnShopBack.addEventListener('click', () => closeShop());
tabCampaignMain.addEventListener('click', () => {
  campaignTab = 'main';
  renderCampaignGrid(game.save);
});
tabCampaignRift.addEventListener('click', () => {
  campaignTab = 'rift';
  renderCampaignGrid(game.save);
});
btnCampaignContinue.addEventListener('click', () => {
  if (campaignTab === 'rift') {
    openRiftBriefing(getNextUnlockedRiftLevelId(game.save.clearedRiftLevels));
  } else {
    openBriefing(getNextUnlockedStoryLevelId(game.save.clearedStoryLevels));
  }
});
btnCampaignPrologue.addEventListener('click', () => {
  campaignOpen = false;
  if (campaignTab === 'rift') {
    startCinema(getRiftIntroCutscene(), () => {
      openCampaign();
    });
    return;
  }
  startCinema(getPrologueCutscene(), () => {
    game.markPrologueSeen();
    openCampaign();
  });
});
btnCampaignBack.addEventListener('click', () => closeCampaign());
btnBriefGo.addEventListener('click', () => {
  if (briefLevelId !== null) {
    launchStoryLevelWithPrologue(briefLevelId);
  }
});
btnBriefBack.addEventListener('click', () => closeBriefing());
btnEndingRevenge.addEventListener('click', () => applyEndingChoice('revenge'));
btnEndingRedemption.addEventListener('click', () => applyEndingChoice('redemption'));
btnNextStory.addEventListener('click', () => {
  if (lastSummary?.mode === 'rift' && lastSummary.riftLevelId) {
    const rid = lastSummary.riftLevelId;
    if (rid < RIFT_CAMPAIGN_LEVELS.length) {
      game.goToTitle();
      campaignTab = 'rift';
      openRiftBriefing(rid + 1);
    } else {
      game.startRiftEndless();
    }
    return;
  }
  const id = lastSummary?.storyLevelId;
  if (id && id < CAMPAIGN_LEVELS.length) {
    game.goToTitle();
    openBriefing(id + 1);
  } else {
    game.startRun();
  }
});
btnTitleMute.addEventListener('click', (e) => {
  game.toggleMute();
  // Blur only on pointer clicks (e.detail > 0) so keyboard Tab/Space accessibility stays intact.
  if (e.detail > 0) btnTitleMute.blur();
});
btnHudMute.addEventListener('click', (e) => {
  game.toggleMute();
  if (e.detail > 0) btnHudMute.blur();
});
btnHudPause.addEventListener('click', (e) => {
  game.togglePause();
  if (e.detail > 0) btnHudPause.blur();
});
btnResume.addEventListener('click', () => game.resume());
btnPauseRestart.addEventListener('click', () => game.restartCurrentMode());
btnPauseMenu.addEventListener('click', () => game.goToTitle());
btnRestart.addEventListener('click', () => game.restartCurrentMode());
btnGameOverMenu.addEventListener('click', () => game.goToTitle());

function syncStoryCommDOM(): void {
  const comm = game.activeStoryComm;
  if (game.state !== 'PLAYING' || cutscene.isActive() || !comm || comm.timer <= 0) {
    storyCommBar.classList.add('hidden');
    return;
  }

  const key = `${comm.speaker}|${comm.text}`;
  if (key !== lastSpokenCommKey) {
    lastSpokenCommKey = key;
    const isMirrorComm = /^MIRROR-01\b/i.test(comm.text.trim());
    const isPunishment = comm.speaker === 'PUNISHMENT' || comm.speaker === 'ARCHITECT';
    const accent = isPunishment
      ? '#ff3366'
      : comm.speaker === 'SUBJECT-00'
        ? '#d473ff'
        : comm.speaker === 'SUBJECT-02'
          ? '#22f59e'
          : '#7df9ff';
    storyCommBar.style.borderColor = accent;
    storyCommSpeaker.style.color = accent;
    storyCommSpeaker.style.background = `${accent}24`;
    const speakerLabel = isMirrorComm
      ? 'MIRROR-01'
      : comm.speaker === 'PUNISHMENT'
        ? 'ARCHITECT'
        : comm.speaker === 'LIBERATED'
          ? 'FREE RUN'
          : comm.speaker;
    storyCommSpeaker.textContent = speakerLabel;
    storyCommText.textContent = comm.text;
    game.audio.speak(comm.speaker, comm.text, isMirrorComm ? 'MIRROR-01' : undefined);
  }
  const fade = Math.min(1, comm.timer / 0.4, (comm.maxTimer - comm.timer + 0.12) / 0.25);
  storyCommBar.style.opacity = String(Math.max(0, Math.min(1, fade)));
  storyCommBar.classList.remove('hidden');
}

// Main animation loop
let lastTime = performance.now();
function frame(now: number): void {
  const dt = (now - lastTime) / 1000;
  lastTime = now;

  if (cutscene.isActive()) {
    game.elapsedTime += Math.min(Math.max(dt, 0), 0.05);
    cutscene.update(dt);
    syncCinemaUI();
    renderer.render(game, cutscene);
  } else {
    game.update(dt);
    syncStoryCommDOM();
    renderer.render(game);
  }
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
