import { ACHIEVEMENTS, evaluateAchievementUnlocks } from './achievements.ts';
import { SynthAudio } from './audio.ts';
import {
  CAMPAIGN_LEVELS,
  getRiftLevelById,
  getStoryLevelById,
  isRiftLevelUnlocked,
  isStoryLevelUnlocked,
  LIBERATED_QUIPS,
  PUNISHMENT_QUIPS,
  RIFT_CAMPAIGN_LEVELS,
  type LevelMutatorKind,
  type RiftLevelDef,
  type StoryLevelDef,
} from './campaign.ts';
import { ChunkGenerator } from './chunks.ts';
import { STORY_BUFF_META } from './cutscene.ts';
import { createRagdollFromPlayer, updateRagdoll, type RagdollBody } from './ragdoll.ts';
import {
  isEntityActiveInDimension,
  RiftChunkGenerator,
  type RiftAbilityFlags,
} from './riftChunks.ts';
import {
  SURPRISE_EVENT_BANNER_TIME,
  SURPRISE_EVENT_FIRST_DELAY,
  SURPRISE_EVENT_MAX_INTERVAL,
  SURPRISE_EVENT_MIN_INTERVAL,
  getSurpriseEventDef,
  pickSurpriseEventKind,
  type SurpriseEventDef,
  type SurpriseEventKind,
} from './events.ts';
import { getSkinById, isValidSkinId, resolveSkinColors, SKINS, type SkinDef, type SkinPerks } from './skins.ts';
import { loadSaveData, persistSaveData } from './storage.ts';
import {
  PHYSICS,
  RIFT,
  THEMES,
  WORLD,
  type Afterimage,
  type AlignmentAxis,
  type Dimension,
  type EnergyOrb,
  type FloatingText,
  type GameState,
  type GravityDir,
  type Hazard,
  type InputReleaseReason,
  type InputSource,
  type Particle,
  type Platform,
  type Rect,
  type RunMode,
  type RunSummary,
  type SaveData,
  type SkinId,
  type StoryBuffKind,
  type StoryEnding,
  type ThemePalette,
} from './types.ts';

export interface PlayerState {
  x: number;
  /** Feet Y coordinate in logical world space. */
  y: number;
  vy: number;
  grounded: boolean;
  standingPlatformId: number | null;
  standingOneWay: boolean;
  sliding: boolean;
  slideTimer: number;
  coyoteTimer: number;
  jumpBufferTimer: number;
  jumpBufferSource: InputSource;
  jumpHeld: boolean;
  downHeld: boolean;
  /** Allows keyboard early-release jump-cut; disabled for an in-flight jump if paused while holding Jump. */
  allowJumpCut: boolean;
  lastJumpSource: InputSource;
  dropThroughTimer: number;
  dropThroughPlatformId: number | null;
  /** Buffers a slide if Down was triggered mid-air right before touchdown. */
  landSlideBuffered: boolean;
  landSlideSource: InputSource;
  squashX: number;
  squashY: number;
  runCycle: number;
}

export interface HudSnapshot {
  score: number;
  energy: number;
  bestScore: number;
  shieldCharge: number;
  shieldChargeCost: number;
  shieldActive: boolean;
  shieldTimer: number;
  shieldDuration: number;
  comboMultiplier: number;
  difficultyTag: string;
  difficultyColor: string;
  mode: RunMode;
  storyLevelId: number | null;
  storyProgress: number;
  punishmentLoop: boolean;
  liberatedLoop: boolean;
  riftLevelId: number | null;
  dimension: Dimension;
  dimensionCooldown: number;
  dimensionCooldownMax: number;
  gravityDir: GravityDir;
  gravityCooldown: number;
  gravityCooldownMax: number;
  canDimensionSwitch: boolean;
  canGravityFlip: boolean;
}

export interface GameHooks {
  onStateChange: (state: GameState, summary?: RunSummary) => void;
  onHudUpdate: (hud: HudSnapshot) => void;
  onMilestone: (title: string, color: string) => void;
  onSaveChange: (save: SaveData) => void;
}

/** Returns 0-based difficulty tier index (0..3) directly matching the color-coded theme. */
export function getDifficultyIndexForScore(score: number): number {
  for (let i = THEMES.length - 1; i >= 0; i--) {
    if (score >= THEMES[i].minScore) return i;
  }
  return 0;
}

/** Constant target speed for the active difficulty tier — speed only steps up when color changes. */
export function computeTargetSpeedForScore(score: number): number {
  const idx = getDifficultyIndexForScore(score);
  return THEMES[idx].speed;
}

/** Shrinks a rectangle symmetrically around its center for forgiving hazard collision. */
export function shrinkRect(r: Rect, ratio: number): Rect {
  const dx = (r.w * ratio) / 2;
  const dy = (r.h * ratio) / 2;
  return {
    x: r.x + dx,
    y: r.y + dy,
    w: Math.max(2, r.w - dx * 2),
    h: Math.max(2, r.h - dy * 2),
  };
}

export function rectsOverlap(a: Rect, b: Rect): boolean {
  return a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;
}

export class NeonRunnerGame {
  public state: GameState = 'TITLE';
  public runMode: RunMode = 'endless';
  public currentStoryLevelId: number | null = null;
  public currentRiftLevelId: number | null = null;
  public levelGoalDistance = 0;
  public activeStoryBuff: StoryBuffKind | null = null;
  public storyCleared = false;
  public riftCleared = false;

  // v1.6 Dual-Dimension & Gravity Flip runtime state
  public dimension: Dimension = 'real';
  public dimensionCooldown = 0;
  public dimFlashTimer = 0;
  public dimChromaTimer = 0;
  public gravityDir: GravityDir = 1;
  public gravityCooldown = 0;
  public gravityFlipAnim = 0;
  public gravityWaveTimer = 0;
  public riftAbilities: RiftAbilityFlags = { dimension: false, gravity: false };
  public perfectShiftStreak = 0;
  private riftTookHit = false;
  private pendingInvertedMeters = 0;
  private riftPatternCursor = 0;
  private riftEndlessToggle = false;
  private readonly riftChunks = new RiftChunkGenerator();
  public activeStoryComm: { speaker: string; text: string; timer: number; maxTimer: number } | null = null;
  public readonly audio: SynthAudio;
  public save: SaveData;

  public speed: number = PHYSICS.BASE_SPEED;
  public runTime = 0;
  public worldScroll = 0;
  public elapsedTime = 0;
  public distanceScore = 0;
  public bonusScore = 0;
  public runEnergy = 0;
  public themeIndex = 0;
  public prevThemeIndex = 0;
  public themeBlend = 1;
  public nextApexMilestone: number = THEMES[THEMES.length - 1].minScore + PHYSICS.APEX_MILESTONE_STEP;
  public tierFlashTimer = 0;
  public nearMissCount = 0;

  // Reward mechanics: combo multiplier + 10-orb timed Neon Shield / Overcharge bonus
  public shieldCharge = 0;
  public shieldTimer = 0;
  public invulnTimer = 0;
  public comboCount = 0;
  public comboMultiplier = 1;
  public comboTimer = 0;

  // Random surprise events: one active at a time, timers freeze while paused.
  public activeEvent: SurpriseEventKind | null = null;
  public eventTimer = 0;
  public eventTotalDuration = 0;
  public nextEventTimer = SURPRISE_EVENT_FIRST_DELAY;
  public eventBannerTimer = 0;

  public get shieldActive(): boolean {
    return this.shieldTimer > 0;
  }

  public hitstopTimer = 0;
  public shakeTimer = 0;
  public shakeIntensity = 0;
  public restartCooldown = 0;

  public player: PlayerState;
  public platforms: Platform[] = [];
  public hazards: (Hazard & { graze?: 'pending' | 'awarded' })[] = [];
  public orbs: EnergyOrb[] = [];
  public particles: Particle[] = [];
  public afterimages: Afterimage[] = [];
  public floatingTexts: FloatingText[] = [];
  public ragdoll: RagdollBody | null = null;

  private static readonly MAX_PARTICLES = 200;
  private static readonly MAX_TRAIL_EMITS_PER_FRAME = 2;

  private readonly chunks = new ChunkGenerator();
  private readonly hooks: GameHooks;
  private generatedUpToX = 0;
  private trailAccumulator = 0;
  private slideFxAccumulator = 0;
  private lastHudKey = '';
  private viewRightWorldExtent: number = WORLD.MIN_VIEW_WIDTH + 520;
  private heldStateProvider: (() => { jumpHeld: boolean; downHeld: boolean }) | null = null;
  private jumpHeldAtPause = false;
  private eventRng: () => number = Math.random;
  private lastEventKind: SurpriseEventKind | null = null;
  private triggeredMidCommIndexes = new Set<number>();
  private punishmentQuipTimer = 12;
  private lastPunishmentQuipIndex = -1;

  constructor(hooks: GameHooks) {
    this.hooks = hooks;
    this.save = loadSaveData();
    this.audio = new SynthAudio(this.save.muted);
    this.player = this.createInitialPlayer();
    this.setupTitleDemoWorld();
    this.audio.startBgm(0, 'menu');
  }

  public setHeldStateProvider(provider: () => { jumpHeld: boolean; downHeld: boolean }): void {
    this.heldStateProvider = provider;
  }

  public setEventRng(rng: () => number): void {
    this.eventRng = rng;
  }

  private resetSurpriseEvents(): void {
    const mutator = this.getActiveMutator();
    const storm = mutator === 'event_storm' || mutator === 'root_override';
    this.activeEvent = null;
    this.eventTimer = 0;
    this.eventTotalDuration = 0;
    this.nextEventTimer = storm ? 4 : SURPRISE_EVENT_FIRST_DELAY;
    this.eventBannerTimer = 0;
    this.lastEventKind = null;
  }

  private rollEventInterval(): number {
    const mutator = this.getActiveMutator();
    if (mutator === 'event_storm' || mutator === 'root_override') {
      return 5 + Math.floor(this.eventRng() * 3);
    }
    const span = SURPRISE_EVENT_MAX_INTERVAL - SURPRISE_EVENT_MIN_INTERVAL + 1;
    const raw = this.eventRng();
    const offset = Math.min(span - 1, Math.max(0, Math.floor(raw * span)));
    return SURPRISE_EVENT_MIN_INTERVAL + offset;
  }

  /** Starts a surprise event immediately; omit kind to pick a random one that differs from the last. */
  public triggerSurpriseEvent(kind?: SurpriseEventKind | null): SurpriseEventKind | null {
    if (this.state !== 'PLAYING') return null;
    const chosen = kind ?? pickSurpriseEventKind(this.eventRng, this.lastEventKind);
    const def: SurpriseEventDef = getSurpriseEventDef(chosen);
    this.activeEvent = chosen;
    this.eventTimer = def.duration;
    this.eventTotalDuration = def.duration;
    this.eventBannerTimer = SURPRISE_EVENT_BANNER_TIME;
    this.lastEventKind = chosen;
    this.nextEventTimer = this.rollEventInterval();
    this.audio.playMilestone();
    const px = this.player.x + WORLD.PLAYER_STAND_W / 2;
    const py = this.player.y - WORLD.PLAYER_STAND_H - 30;
    this.spawnRing(px, this.player.y - 26, def.color, 18, 0.34);
    this.spawnFloatingText(px, py, `${def.code} · ${def.duration}s`, def.color, 1.12);
    this.hooks.onMilestone(`${def.code} // ${def.name} · ${def.duration}s`, def.color);
    return chosen;
  }

  private finishSurpriseEvent(announce = true): void {
    const previous = this.activeEvent;
    this.activeEvent = null;
    this.eventTimer = 0;
    this.eventTotalDuration = 0;
    if (announce && previous) {
      const def = getSurpriseEventDef(previous);
      this.hooks.onMilestone(`EVENT CLEAR // ${def.code}`, '#7df9ff');
    }
  }

  private updateSurpriseEvents(dt: number): void {
    if (this.eventBannerTimer > 0) {
      this.eventBannerTimer = Math.max(0, this.eventBannerTimer - dt);
    }
    if (this.activeEvent) {
      this.eventTimer = Math.max(0, this.eventTimer - dt);
      if (this.eventTimer === 0) {
        this.finishSurpriseEvent();
      }
    }
    if (!this.activeEvent) {
      this.nextEventTimer = Math.max(0, this.nextEventTimer - dt);
      if (this.nextEventTimer === 0) {
        this.triggerSurpriseEvent();
      }
    }
  }

  private createInitialPlayer(): PlayerState {
    return {
      x: WORLD.PLAYER_X,
      y: WORLD.GROUND_Y,
      vy: 0,
      grounded: true,
      standingPlatformId: null,
      standingOneWay: false,
      sliding: false,
      slideTimer: 0,
      coyoteTimer: PHYSICS.COYOTE_TIME,
      jumpBufferTimer: 0,
      jumpBufferSource: 'keyboard',
      jumpHeld: false,
      downHeld: false,
      allowJumpCut: false,
      lastJumpSource: 'keyboard',
      dropThroughTimer: 0,
      dropThroughPlatformId: null,
      landSlideBuffered: false,
      landSlideSource: 'keyboard',
      squashX: 1,
      squashY: 1,
      runCycle: 0,
    };
  }

  public getCurrentTheme(): ThemePalette {
    return THEMES[Math.min(this.themeIndex, THEMES.length - 1)];
  }

  public shouldShowTutorialHints(): boolean {
    return this.state === 'PLAYING' && !this.save.seenTutorial && this.runTime <= 12;
  }

  public getEquippedSkin(): SkinDef {
    return getSkinById(this.save.equippedSkin);
  }

  public getSkinPerks(): SkinPerks {
    return this.getEquippedSkin().perks;
  }

  public getActiveMutator(): LevelMutatorKind {
    return this.getCurrentStoryLevel()?.mutator ?? 'standard';
  }

  public getEffectivePerks(): SkinPerks {
    const base = this.getSkinPerks();
    const mutator = this.getActiveMutator();
    const buff = this.runMode === 'story' ? this.activeStoryBuff : null;
    if (mutator === 'standard' && !buff) return base;

    let orbMagnetRadius = base.orbMagnetRadius + (mutator === 'memory_magnet' ? 42 : 0);
    const comboWindow = mutator === 'combo_hyper' ? Math.max(base.comboWindow, 5) : base.comboWindow;
    const nearMissBonus = base.nearMissBonus + (mutator === 'graze_overclock' ? 80 : 0);
    let shieldChargeCost =
      mutator === 'fast_shield' || mutator === 'root_override'
        ? Math.min(base.shieldChargeCost, 6)
        : base.shieldChargeCost;
    let startShieldDuration =
      mutator === 'root_override'
        ? Math.max(base.startShieldDuration, 12)
        : mutator === 'graze_overclock'
          ? Math.max(base.startShieldDuration, 10)
          : base.startShieldDuration;

    if (buff === 'start_shield') {
      startShieldDuration = Math.max(startShieldDuration, 8);
    } else if (buff === 'magnet_boost') {
      orbMagnetRadius += 36;
    } else if (buff === 'charge_boost') {
      shieldChargeCost = Math.max(4, shieldChargeCost - 2);
    }

    return {
      orbMagnetRadius,
      comboWindow,
      nearMissBonus,
      shieldChargeCost,
      shieldDuration: base.shieldDuration,
      startShieldDuration,
      orbScoreMultiplier: base.orbScoreMultiplier,
    };
  }

  public markPrologueSeen(): void {
    if (this.save.seenPrologue) return;
    this.save = { ...this.save, seenPrologue: true };
    persistSaveData(this.save);
    this.hooks.onSaveChange(this.save);
  }

  public recordStoryChoice(choiceId: string, alignment: AlignmentAxis, buff?: StoryBuffKind): void {
    const nextChoices = { ...this.save.storyChoices, [choiceId]: alignment };
    this.save = {
      ...this.save,
      storyChoices: nextChoices,
      pendingStoryBuff: buff ?? this.save.pendingStoryBuff,
    };
    persistSaveData(this.save);
    this.hooks.onSaveChange(this.save);
  }

  public isSkinStoryUnlocked(skin: SkinDef): boolean {
    if (skin.requiredStoryLevel <= 0) return true;
    return this.save.clearedStoryLevels.includes(skin.requiredStoryLevel);
  }

  public isPunishmentLoop(): boolean {
    return this.runMode === 'endless' && this.save.campaignCompleted && this.save.storyEnding !== 'redemption';
  }

  public isLiberatedLoop(): boolean {
    return this.runMode === 'endless' && this.save.campaignCompleted && this.save.storyEnding === 'redemption';
  }

  public chooseStoryEnding(ending: StoryEnding): void {
    if (!this.save.campaignCompleted) return;
    if (this.save.storyEnding === ending) return;
    this.save = { ...this.save, storyEnding: ending };
    persistSaveData(this.save);
    this.hooks.onSaveChange(this.save);
    this.audio.unlock();
    this.audio.playMilestone();
  }

  public getCurrentStoryLevel(): StoryLevelDef | null {
    if (this.runMode !== 'story' || this.currentStoryLevelId === null) return null;
    return getStoryLevelById(this.currentStoryLevelId) ?? null;
  }

  public getCurrentRiftLevel(): RiftLevelDef | null {
    if (this.runMode !== 'rift' || this.currentRiftLevelId === null) return null;
    return getRiftLevelById(this.currentRiftLevelId) ?? null;
  }

  public getStoryProgress(): number {
    if ((this.runMode !== 'story' && this.runMode !== 'rift') || this.levelGoalDistance <= 0) return 0;
    return Math.max(0, Math.min(1, this.worldScroll / this.levelGoalDistance));
  }

  public getGoalGateWorldX(): number | null {
    if ((this.runMode !== 'story' && this.runMode !== 'rift') || this.levelGoalDistance <= 0) return null;
    return WORLD.PLAYER_X + (this.levelGoalDistance - this.worldScroll);
  }

  public toggleReducedMotion(): boolean {
    const next = !this.save.reducedMotion;
    this.save = { ...this.save, reducedMotion: next };
    persistSaveData(this.save);
    this.hooks.onSaveChange(this.save);
    return next;
  }

  private checkAndNotifyAchievements(persist = true): void {
    const newly = evaluateAchievementUnlocks(this.save.achievements);
    if (newly.length > 0) {
      this.audio.playAchievement();
      for (const id of newly) {
        const def = ACHIEVEMENTS.find((a) => a.id === id);
        if (def) {
          this.hooks.onMilestone(`成就解锁 // ${def.title}`, '#ffe64d');
        }
      }
      if (persist) {
        persistSaveData(this.save);
        this.hooks.onSaveChange(this.save);
      }
    } else if (persist) {
      persistSaveData(this.save);
    }
  }

  private flushInvertedMeters(persist = false): void {
    if (this.pendingInvertedMeters <= 0) return;
    this.save.achievements.invertedMeters += this.pendingInvertedMeters;
    this.pendingInvertedMeters = 0;
    this.checkAndNotifyAchievements(persist);
  }

  public getNextUnlockableSkin(): SkinDef | null {
    let nextUnlockedStory: SkinDef | null = null;
    let nextAny: SkinDef | null = null;
    for (const skin of SKINS) {
      if (this.save.unlockedSkins.includes(skin.id)) continue;
      if (!nextAny || skin.cost < nextAny.cost) {
        nextAny = skin;
      }
      if (this.isSkinStoryUnlocked(skin) && (!nextUnlockedStory || skin.cost < nextUnlockedStory.cost)) {
        nextUnlockedStory = skin;
      }
    }
    return nextUnlockedStory ?? nextAny;
  }

  public hasAffordableSkin(): boolean {
    for (const skin of SKINS) {
      if (this.save.unlockedSkins.includes(skin.id)) continue;
      if (this.isSkinStoryUnlocked(skin) && this.save.totalEnergy >= skin.cost) {
        return true;
      }
    }
    return false;
  }

  public selectOrBuySkin(
    skinId: SkinId,
  ): { ok: boolean; status: 'equipped' | 'unlocked' | 'insufficient' | 'story_locked' | 'invalid'; skin?: SkinDef } {
    if (!isValidSkinId(skinId)) {
      return { ok: false, status: 'invalid' };
    }
    const skin = getSkinById(skinId);
    const alreadyUnlocked = this.save.unlockedSkins.includes(skinId);

    if (alreadyUnlocked) {
      if (this.save.equippedSkin !== skinId) {
        this.save = { ...this.save, equippedSkin: skinId };
        persistSaveData(this.save);
        this.hooks.onSaveChange(this.save);
      }
      this.audio.unlock();
      this.audio.playUiClick();
      const colors = resolveSkinColors(skin, this.getCurrentTheme());
      this.spawnBurst(this.player.x + WORLD.PLAYER_STAND_W / 2, this.player.y - 26, colors.primary, 10, 'square');
      return { ok: true, status: 'equipped', skin };
    }

    if (!this.isSkinStoryUnlocked(skin)) {
      return { ok: false, status: 'story_locked', skin };
    }

    if (this.save.totalEnergy < skin.cost) {
      return { ok: false, status: 'insufficient', skin };
    }

    this.save = {
      ...this.save,
      totalEnergy: this.save.totalEnergy - skin.cost,
      unlockedSkins: [...this.save.unlockedSkins, skinId],
      equippedSkin: skinId,
    };
    persistSaveData(this.save);
    this.hooks.onSaveChange(this.save);
    this.audio.unlock();
    this.audio.playReward();

    const colors = resolveSkinColors(skin, this.getCurrentTheme());
    const px = this.player.x + WORLD.PLAYER_STAND_W / 2;
    const py = this.player.y - 26;
    this.spawnBurst(px, py, colors.primary, 16, 'shard');
    this.spawnRing(px, py, colors.primary, 16, 0.36);
    return { ok: true, status: 'unlocked', skin };
  }

  public getScore(): number {
    return Math.floor(this.distanceScore + this.bonusScore);
  }

  public setVisibleWorldWidth(width: number): void {
    this.viewRightWorldExtent = Math.max(WORLD.MIN_VIEW_WIDTH, width) + 560;
  }

  public toggleMute(): boolean {
    const muted = this.audio.toggleMute();
    this.save = { ...this.save, muted };
    persistSaveData(this.save);
    this.hooks.onSaveChange(this.save);
    return muted;
  }

  private setupTitleDemoWorld(): void {
    this.chunks.reset();
    this.platforms = [];
    this.hazards = [];
    this.orbs = [];
    this.particles = [];
    this.afterimages = [];
    this.floatingTexts = [];
    this.ragdoll = null;
    this.runTime = 0;
    this.worldScroll = 0;
    this.distanceScore = 0;
    this.bonusScore = 0;
    this.runEnergy = 0;
    this.storyCleared = false;
    this.riftCleared = false;
    this.activeStoryComm = null;
    this.dimension = 'real';
    this.dimensionCooldown = 0;
    this.dimFlashTimer = 0;
    this.dimChromaTimer = 0;
    this.gravityDir = 1;
    this.gravityCooldown = 0;
    this.gravityFlipAnim = 0;
    this.gravityWaveTimer = 0;
    this.riftAbilities = { dimension: false, gravity: false };
    this.speed = PHYSICS.BASE_SPEED * 0.85;
    this.themeIndex = 0;
    this.prevThemeIndex = 0;
    this.themeBlend = 1;
    this.nextApexMilestone = THEMES[THEMES.length - 1].minScore + PHYSICS.APEX_MILESTONE_STEP;
    this.tierFlashTimer = 0;
    this.nearMissCount = 0;
    this.shieldTimer = 0;
    this.shieldCharge = 0;
    this.invulnTimer = 0;
    this.comboCount = 0;
    this.comboMultiplier = 1;
    this.comboTimer = 0;
    this.resetSurpriseEvents();
    this.hitstopTimer = 0;
    this.shakeTimer = 0;
    this.shakeIntensity = 0;
    this.restartCooldown = 0;
    this.trailAccumulator = 0;
    this.slideFxAccumulator = 0;
    this.lastHudKey = '';
    this.jumpHeldAtPause = false;
    this.player = this.createInitialPlayer();

    this.platforms.push({
      id: 0,
      x: -200,
      y: WORLD.GROUND_Y,
      w: 2600,
      h: WORLD.GROUND_THICKNESS,
      oneWay: false,
      tier: 0,
    });
    this.generatedUpToX = 2400;
  }

  public startRun(): void {
    this.runMode = 'endless';
    this.currentStoryLevelId = null;
    this.currentRiftLevelId = null;
    this.levelGoalDistance = 0;
    this.activeStoryBuff = null;
    this.riftAbilities = { dimension: false, gravity: false };
    this.audio.unlock();
    this.audio.playUiClick();
    this.resetRunState();
    this.state = 'PLAYING';
    this.audio.setSlideModulation(false);
    this.audio.startBgm(0, 'playing');
    if (this.save.campaignCompleted) {
      if (this.save.storyEnding === 'redemption') {
        this.activeStoryComm = {
          speaker: 'LIBERATED',
          text: 'SUBJECT-00：开源自由赛道上线！全员安全归来，放开跑吧！',
          timer: 4.0,
          maxTimer: 4.0,
        };
      } else {
        this.activeStoryComm = {
          speaker: 'SYSTEM',
          text: '惩罚循环已启动：受试者 = ARCHITECT · 无限循环无退出键',
          timer: 4.0,
          maxTimer: 4.0,
        };
      }
    }
    this.hooks.onStateChange('PLAYING');
    this.syncHud(true);
  }

  public startStoryLevel(levelId: number): boolean {
    const level = getStoryLevelById(levelId);
    if (!level || !isStoryLevelUnlocked(level.id, this.save.clearedStoryLevels)) {
      return false;
    }
    this.runMode = 'story';
    this.currentStoryLevelId = level.id;
    this.currentRiftLevelId = null;
    this.levelGoalDistance = level.targetDistance;
    this.riftAbilities = { dimension: false, gravity: false };
    const consumedBuff = this.save.pendingStoryBuff;
    this.activeStoryBuff = consumedBuff;
    if (consumedBuff) {
      this.save = { ...this.save, pendingStoryBuff: null };
      persistSaveData(this.save);
      this.hooks.onSaveChange(this.save);
    }
    this.audio.unlock();
    this.audio.playUiClick();
    this.resetRunState(level.tierIndex);
    this.state = 'PLAYING';
    this.audio.setSlideModulation(false);
    this.audio.startBgm(level.tierIndex, 'playing');
    this.hooks.onStateChange('PLAYING');
    if (consumedBuff) {
      const meta = STORY_BUFF_META[consumedBuff];
      this.hooks.onMilestone(`剧情增益 // ${meta.label}`, meta.color);
    }
    this.syncHud(true);
    return true;
  }

  public startRiftLevel(levelId: number): boolean {
    const level = getRiftLevelById(levelId);
    if (!level || !isRiftLevelUnlocked(level.id, this.save.clearedRiftLevels)) {
      return false;
    }
    this.runMode = 'rift';
    this.currentStoryLevelId = null;
    this.currentRiftLevelId = level.id;
    this.levelGoalDistance = level.targetDistance;
    this.activeStoryBuff = null;
    this.riftAbilities = {
      dimension: level.enableDimension,
      gravity: level.enableGravity,
    };
    this.audio.unlock();
    this.audio.playUiClick();
    this.resetRunState(level.tierIndex);
    this.state = 'PLAYING';
    this.audio.setSlideModulation(false);
    this.audio.startBgm(level.tierIndex, 'playing');
    this.hooks.onStateChange('PLAYING');
    this.syncHud(true);
    return true;
  }

  public startRiftEndless(): void {
    this.runMode = 'rift_endless';
    this.currentStoryLevelId = null;
    this.currentRiftLevelId = null;
    this.levelGoalDistance = 0;
    this.activeStoryBuff = null;
    this.riftAbilities = { dimension: true, gravity: true };
    this.audio.unlock();
    this.audio.playUiClick();
    this.resetRunState(0);
    this.state = 'PLAYING';
    this.audio.setSlideModulation(false);
    this.audio.startBgm(0, 'playing');
    this.activeStoryComm = {
      speaker: 'SYSTEM',
      text: '裂缝无尽模式已启动：Q 切换维度 · E 反转重力',
      timer: 4.0,
      maxTimer: 4.0,
    };
    this.hooks.onStateChange('PLAYING');
    this.syncHud(true);
  }

  public restartCurrentMode(): void {
    if (this.runMode === 'story' && this.currentStoryLevelId !== null) {
      this.startStoryLevel(this.currentStoryLevelId);
      return;
    }
    if (this.runMode === 'rift' && this.currentRiftLevelId !== null) {
      this.startRiftLevel(this.currentRiftLevelId);
      return;
    }
    if (this.runMode === 'rift_endless') {
      this.startRiftEndless();
      return;
    }
    this.startRun();
  }

  public goToTitle(): void {
    this.flushInvertedMeters(true);
    this.audio.stopSpeech();
    this.audio.setSlideModulation(false);
    this.audio.setBgmTier(0);
    this.audio.setBgmMode('menu');
    this.audio.playUiClick();
    this.state = 'TITLE';
    this.setupTitleDemoWorld();
    this.hooks.onStateChange('TITLE');
    this.hooks.onSaveChange(this.save);
  }

  public pause(): void {
    if (this.state !== 'PLAYING') return;
    this.audio.stopSpeech();
    this.jumpHeldAtPause = this.player.jumpHeld;
    this.audio.setBgmMode('menu');
    this.audio.playUiClick();
    this.state = 'PAUSED';
    this.player.jumpHeld = false;
    this.player.downHeld = false;
    this.player.jumpBufferTimer = 0;
    this.player.landSlideBuffered = false;
    this.hooks.onStateChange('PAUSED');
  }

  public resume(): void {
    if (this.state !== 'PAUSED') return;
    this.audio.playUiClick();
    this.state = 'PLAYING';

    // Re-sync actual held input state on resume so held keys stay active and no stale keys stick.
    const liveHeld = this.heldStateProvider?.();
    if (liveHeld) {
      this.player.jumpHeld = liveHeld.jumpHeld;
      this.player.downHeld = liveHeld.downHeld;
    } else {
      this.player.jumpHeld = this.jumpHeldAtPause;
    }

    const ascending = this.gravityDir === 1 ? this.player.vy < 0 : this.player.vy > 0;
    if (this.jumpHeldAtPause && !this.player.jumpHeld && !this.player.grounded && ascending) {
      // User was holding full-jump before pause and released key while paused (e.g. to click Resume):
      // preserve the remaining jump arc instead of abruptly applying jump-cut gravity on frame 1.
      this.player.allowJumpCut = false;
    }
    this.jumpHeldAtPause = false;

    // If Down is no longer held on resume and min slide elapsed, stand up cleanly.
    if (this.player.sliding && !this.player.downHeld && this.player.slideTimer <= 0) {
      this.player.sliding = false;
    }

    this.audio.setBgmMode('playing');
    this.audio.setSlideModulation(this.player.sliding);
    this.hooks.onStateChange('PLAYING');
  }

  public togglePause(): void {
    if (this.state === 'PLAYING') {
      this.pause();
    } else if (this.state === 'PAUSED') {
      this.resume();
    }
  }

  private resetRunState(initialTierIndex = 0): void {
    this.flushInvertedMeters(true);
    this.audio.stopSpeech();
    this.chunks.reset();
    this.runTime = 0;
    const clampedTier = Math.max(0, Math.min(THEMES.length - 1, initialTierIndex));
    this.themeIndex = clampedTier;
    this.prevThemeIndex = clampedTier;
    this.themeBlend = 1;
    this.speed = THEMES[clampedTier].speed;
    this.worldScroll = 0;
    this.distanceScore = 0;
    this.bonusScore = 0;
    this.runEnergy = 0;
    this.storyCleared = false;
    this.riftCleared = false;
    this.riftTookHit = false;
    this.dimension = 'real';
    this.dimensionCooldown = 0;
    this.dimFlashTimer = 0;
    this.dimChromaTimer = 0;
    this.gravityDir = 1;
    this.gravityCooldown = 0;
    this.gravityFlipAnim = 0;
    this.gravityWaveTimer = 0;
    this.perfectShiftStreak = 0;
    this.pendingInvertedMeters = 0;
    this.riftPatternCursor = 0;
    this.riftEndlessToggle = false;
    this.riftChunks.reset();
    this.activeStoryComm = null;
    this.triggeredMidCommIndexes.clear();
    this.punishmentQuipTimer = 11;
    this.lastPunishmentQuipIndex = -1;
    this.nextApexMilestone = THEMES[THEMES.length - 1].minScore + PHYSICS.APEX_MILESTONE_STEP;
    this.tierFlashTimer = 0;
    this.nearMissCount = 0;

    this.shieldCharge = 0;
    this.shieldTimer = 0;
    this.invulnTimer = 0;
    this.comboCount = 0;
    this.comboMultiplier = 1;
    this.comboTimer = 0;
    this.resetSurpriseEvents();

    this.hitstopTimer = 0;
    this.shakeTimer = 0;
    this.shakeIntensity = 0;
    this.restartCooldown = 0;
    this.trailAccumulator = 0;
    this.slideFxAccumulator = 0;
    this.lastHudKey = '';
    this.jumpHeldAtPause = false;

    this.player = this.createInitialPlayer();
    this.platforms = [];
    this.hazards = [];
    this.orbs = [];
    this.particles = [];
    this.afterimages = [];
    this.floatingTexts = [];
    this.ragdoll = null;

    const startChunk = this.chunks.createStartChunk();
    this.appendChunk(startChunk);
    this.ensureWorldGenerated();

    const perks = this.getEffectivePerks();
    if (perks.startShieldDuration > 0) {
      const skin = this.getEquippedSkin();
      const colors = resolveSkinColors(skin, this.getCurrentTheme());
      this.shieldTimer = perks.startShieldDuration;
      this.spawnRing(this.player.x + WORLD.PLAYER_STAND_W / 2, this.player.y - 26, colors.secondary, 14, 0.34);
      this.spawnFloatingText(
        this.player.x + WORLD.PLAYER_STAND_W / 2,
        this.player.y - WORLD.PLAYER_STAND_H - 12,
        `SHIELD ${perks.startShieldDuration}s`,
        colors.secondary,
        1.1,
      );
    }
  }

  private appendChunk(chunk: ReturnType<ChunkGenerator['createStartChunk']>): void {
    this.platforms.push(...chunk.platforms);
    this.hazards.push(...chunk.hazards);
    this.orbs.push(...chunk.orbs);
    this.generatedUpToX = chunk.endX;
  }

  private ensureWorldGenerated(): void {
    while (this.generatedUpToX < this.viewRightWorldExtent) {
      if (this.runMode === 'rift') {
        const level = this.getCurrentRiftLevel();
        const seq = level?.patternSequence ?? ['rift_bridge'];
        const forced = seq[this.riftPatternCursor % seq.length];
        this.riftPatternCursor += 1;
        const next = this.riftChunks.generateNext(
          this.generatedUpToX,
          this.speed,
          this.themeIndex,
          this.riftAbilities,
          forced,
        );
        this.appendChunk(next);
      } else if (this.runMode === 'rift_endless') {
        this.riftEndlessToggle = !this.riftEndlessToggle;
        if (this.riftEndlessToggle) {
          const next = this.riftChunks.generateNext(
            this.generatedUpToX,
            this.speed,
            this.themeIndex,
            this.riftAbilities,
          );
          this.appendChunk(next);
        } else {
          const next = this.chunks.generateNext(
            this.generatedUpToX,
            this.getScore(),
            this.speed,
            this.themeIndex,
          );
          this.appendChunk(next);
        }
      } else {
        const next = this.chunks.generateNext(
          this.generatedUpToX,
          this.getScore(),
          this.speed,
          this.themeIndex,
        );
        this.appendChunk(next);
      }
    }
  }

  // --- Input handlers ---

  public onJumpPress(source: InputSource): void {
    this.audio.unlock();
    if (this.state === 'TITLE') {
      this.startRun();
      return;
    }
    if (this.state === 'GAME_OVER') {
      if (this.restartCooldown <= 0 && !this.storyCleared && !this.riftCleared) {
        this.restartCurrentMode();
      }
      return;
    }
    if (this.state !== 'PLAYING') return;

    this.player.jumpHeld = source === 'keyboard';
    this.player.jumpBufferTimer = PHYSICS.JUMP_BUFFER_TIME;
    this.player.jumpBufferSource = source;
    this.player.landSlideBuffered = false;

    this.tryConsumeJumpBuffer();
  }

  public onJumpRelease(reason: InputReleaseReason = 'user'): void {
    const wasHeld = this.player.jumpHeld;
    this.player.jumpHeld = false;
    const ascending = this.gravityDir === 1 ? this.player.vy < 0 : this.player.vy > 0;
    if (reason === 'system' && wasHeld && !this.player.grounded && ascending) {
      // System focus loss (blur/visibilitychange) is not an intentional short-hop release:
      // preserve the remaining full-jump arc regardless of blur vs visibilitychange ordering.
      this.player.allowJumpCut = false;
    }
  }

  /** Mobile ergonomic tap during gameplay: instant dimension switch (or gravity flip if dim is off). */
  public onMobileTapSkill(): boolean {
    if (this.state !== 'PLAYING') return false;
    if (this.riftAbilities.dimension) return this.onDimensionSwitch();
    if (this.riftAbilities.gravity) return this.onGravityFlip();
    return false;
  }

  /** Mobile ergonomic left/right swipe during gameplay: gravity flip (or dimension switch if grav is off). */
  public onMobileHorizontalSkill(): boolean {
    if (this.state !== 'PLAYING') return false;
    if (this.riftAbilities.gravity) return this.onGravityFlip();
    if (this.riftAbilities.dimension) return this.onDimensionSwitch();
    return false;
  }

  public onDimensionSwitch(): boolean {
    this.audio.unlock();
    if (this.state !== 'PLAYING' || !this.riftAbilities.dimension) return false;
    if (this.dimensionCooldown > 0) return false;

    const targetDim: Dimension = this.dimension === 'real' ? 'virtual' : 'real';
    const hurtbox = this.getPlayerHurtbox();
    for (const h of this.hazards) {
      if (!isEntityActiveInDimension(h.dimension, targetDim)) continue;
      const hazardBox = shrinkRect({ x: h.x, y: h.y, w: h.w, h: h.h }, WORLD.HITBOX_SHRINK);
      if (rectsOverlap(hurtbox, hazardBox)) {
        // Prevent embedding directly inside a solid hazard in the target dimension.
        this.audio.playDimensionBlocked();
        const vis = this.getPlayerVisualRect();
        this.spawnFloatingText(vis.x + vis.w / 2, vis.y - 10, '相位受阻', '#ff9966', 0.95);
        return false;
      }
    }

    // Detect whether this switch dodged an imminent hazard in the previous dimension.
    const prevDim = this.dimension;
    const vis = this.getPlayerVisualRect();
    let dodgedImminent = false;
    for (const h of this.hazards) {
      if (h.dimension !== prevDim) continue;
      const ahead = h.x - (vis.x + vis.w);
      const overlapsVert = vis.y < h.y + h.h && vis.y + vis.h > h.y;
      if (overlapsVert && ahead >= -16 && ahead <= RIFT.PERFECT_SHIFT_LOOKAHEAD) {
        dodgedImminent = true;
        break;
      }
    }

    this.dimension = targetDim;
    this.dimensionCooldown = RIFT.DIM_COOLDOWN;
    this.dimFlashTimer = 0.28;
    this.dimChromaTimer = 0.24;
    this.audio.playDimensionShift(targetDim);

    // Detach immediately if standing on a platform exclusive to the previous dimension.
    if (this.player.grounded && this.player.standingPlatformId !== null) {
      const stood = this.platforms.find((p) => p.id === this.player.standingPlatformId);
      if (stood && !isEntityActiveInDimension(stood.dimension, targetDim)) {
        this.player.grounded = false;
        this.player.standingPlatformId = null;
        this.player.standingOneWay = false;
        this.player.coyoteTimer = PHYSICS.COYOTE_TIME;
        this.player.sliding = false;
        this.player.slideTimer = 0;
      }
    }

    // Visual burst + afterimage
    const cx = vis.x + vis.w / 2;
    const cy = vis.y + vis.h / 2;
    const fxColor = targetDim === 'virtual' ? RIFT.VIRTUAL_COLOR : RIFT.REAL_COLOR;
    this.afterimages.push({
      x: vis.x,
      y: vis.y + vis.h,
      w: vis.w,
      h: vis.h,
      sliding: this.player.sliding,
      alpha: 0.72,
    });
    if (!this.save.reducedMotion) {
      this.spawnRing(cx, cy, fxColor, 18, 0.3);
      this.spawnBurst(cx, cy, fxColor, 12, 'shard');
    } else {
      this.spawnRing(cx, cy, fxColor, 12, 0.2);
    }

    // Achievements & Perfect Shift streak
    this.save.achievements.totalShifts += 1;
    if (dodgedImminent) {
      this.perfectShiftStreak += 1;
      if (this.perfectShiftStreak > this.save.achievements.bestPerfectShiftStreak) {
        this.save.achievements.bestPerfectShiftStreak = this.perfectShiftStreak;
      }
      this.bonusScore += RIFT.PERFECT_SHIFT_BONUS;
      this.spawnFloatingText(
        cx,
        vis.y - 14,
        `PHASE DODGE +${RIFT.PERFECT_SHIFT_BONUS} (${this.perfectShiftStreak})`,
        fxColor,
        1.06,
      );
    } else {
      this.perfectShiftStreak = 0;
    }
    this.checkAndNotifyAchievements(true);
    this.syncHud(true);
    return true;
  }

  public onGravityFlip(): boolean {
    this.audio.unlock();
    if (this.state !== 'PLAYING' || !this.riftAbilities.gravity) return false;
    if (this.gravityCooldown > 0) return false;

    const oldVis = this.getPlayerVisualRect();
    const nextDir: GravityDir = this.gravityDir === 1 ? -1 : 1;
    this.gravityDir = nextDir;
    // Keep newly-standing body clear of the previous surface even when flipping out of a slide.
    this.player.y =
      nextDir === -1
        ? Math.min(oldVis.y, oldVis.y + oldVis.h - WORLD.PLAYER_STAND_H)
        : Math.max(oldVis.y + oldVis.h, oldVis.y + WORLD.PLAYER_STAND_H);
    this.player.grounded = false;
    this.player.standingPlatformId = null;
    this.player.standingOneWay = false;
    this.player.coyoteTimer = 0;
    this.player.sliding = false;
    this.player.slideTimer = 0;
    this.player.landSlideBuffered = false;
    // Smooth initial acceleration toward the new surface (no teleport!)
    this.player.vy = nextDir * 140;
    this.gravityCooldown = RIFT.GRAVITY_COOLDOWN;
    this.gravityFlipAnim = 1;
    this.gravityWaveTimer = 0.28;
    this.audio.playGravityFlip(nextDir);

    const cx = oldVis.x + oldVis.w / 2;
    const cy = oldVis.y + oldVis.h / 2;
    const fxColor = nextDir === -1 ? '#d473ff' : '#00f0ff';
    if (!this.save.reducedMotion) {
      this.spawnRing(cx, cy, fxColor, 16, 0.3);
      this.spawnBurst(cx, cy, fxColor, 10, 'square');
    }

    this.save.achievements.totalFlips += 1;
    this.checkAndNotifyAchievements(true);
    this.syncHud(true);
    return true;
  }

  public onDownPress(source: InputSource): void {
    this.audio.unlock();
    if (this.state !== 'PLAYING') return;

    // Both keyboard hold and touch swipe-and-hold keep sliding active until released.
    this.player.downHeld = true;
    this.player.landSlideSource = source;

    if (this.player.grounded) {
      if (this.player.standingOneWay && this.player.standingPlatformId !== null) {
        this.player.dropThroughPlatformId = this.player.standingPlatformId;
        this.player.dropThroughTimer = PHYSICS.DROP_THROUGH_DURATION;
        this.player.grounded = false;
        this.player.standingPlatformId = null;
        this.player.standingOneWay = false;
        this.player.coyoteTimer = 0;
        this.player.sliding = false;
        this.player.slideTimer = 0;
        this.player.vy = PHYSICS.DROP_THROUGH_VELOCITY * this.gravityDir;
        this.player.squashX = 0.82;
        this.player.squashY = 1.2;
        this.audio.playDropThrough();
        this.spawnBurst(this.player.x + WORLD.PLAYER_STAND_W / 2, this.player.y, this.getCurrentTheme().rail, 8, 'square');
      } else {
        this.enterSlide(source);
      }
    } else {
      const targetFastFall = PHYSICS.FAST_FALL_VELOCITY * this.gravityDir;
      if (
        (this.gravityDir === 1 && this.player.vy < targetFastFall) ||
        (this.gravityDir === -1 && this.player.vy > targetFastFall)
      ) {
        this.player.vy = targetFastFall;
        this.player.squashX = 0.8;
        this.player.squashY = 1.24;
        this.audio.playDropThrough();
      }
      this.player.landSlideBuffered = true;
      this.player.landSlideSource = source;
    }
  }

  public onDownRelease(_reason: InputReleaseReason = 'user'): void {
    this.player.downHeld = false;
    this.player.landSlideBuffered = false;
  }

  public onQuickConfirm(): void {
    this.audio.unlock();
    if (this.state === 'TITLE') {
      this.startRun();
    } else if (this.state === 'GAME_OVER' && this.restartCooldown <= 0) {
      if (!this.storyCleared && !this.riftCleared) {
        this.restartCurrentMode();
      }
    } else if (this.state === 'PAUSED') {
      this.togglePause();
    }
  }

  private enterSlide(source: InputSource): void {
    const wasSliding = this.player.sliding;
    this.player.sliding = true;
    const targetDuration =
      source === 'touch' ? PHYSICS.MOBILE_SLIDE_DURATION : PHYSICS.KEYBOARD_MIN_SLIDE_DURATION;
    this.player.slideTimer = Math.max(this.player.slideTimer, targetDuration);
    if (!wasSliding) {
      this.player.squashX = 1.18;
      this.player.squashY = 0.82;
      this.audio.playSlide();
      this.spawnSlideStartFx();
    }
  }

  private tryConsumeJumpBuffer(): boolean {
    if (this.player.jumpBufferTimer <= 0) return false;
    if (!this.player.grounded && this.player.coyoteTimer <= 0) return false;

    this.player.grounded = false;
    this.player.standingPlatformId = null;
    this.player.standingOneWay = false;
    this.player.coyoteTimer = 0;
    this.player.jumpBufferTimer = 0;
    this.player.sliding = false;
    this.player.slideTimer = 0;
    this.player.landSlideBuffered = false;
    this.player.vy = PHYSICS.JUMP_VELOCITY * this.gravityDir;
    this.player.lastJumpSource = this.player.jumpBufferSource;
    this.player.allowJumpCut = this.player.jumpBufferSource === 'keyboard';
    this.player.squashX = 0.78;
    this.player.squashY = 1.28;

    this.audio.playJump();
    this.spawnJumpFx();
    return true;
  }

  // --- Frame update ---

  public update(rawDt: number): void {
    // Strictly freeze all game time, hazard oscillation, and animation timers while paused.
    if (this.state === 'PAUSED') return;

    const dt = Math.min(Math.max(rawDt, 0), 0.05);
    this.elapsedTime += dt;

    if (this.state === 'TITLE') {
      this.updateTitleDemo(dt);
      return;
    }

    if (this.state === 'GAME_OVER') {
      // Honor impact hitstop freeze before releasing full shatter explosion and restart countdown.
      if (this.hitstopTimer > 0) {
        this.hitstopTimer = Math.max(0, this.hitstopTimer - dt);
        this.updateParticles(dt * 0.25);
        return;
      }
      if (this.shakeTimer > 0) {
        this.shakeTimer = Math.max(0, this.shakeTimer - dt);
      }
      if (this.restartCooldown > 0) {
        this.restartCooldown = Math.max(0, this.restartCooldown - dt);
      }
      this.updateParticles(dt);
      this.updateAfterimages(dt);
      this.updateFloatingTexts(dt);
      if (this.ragdoll) {
        updateRagdoll(this.ragdoll, dt, this.platforms, this.dimension);
      }
      return;
    }

    if (this.shakeTimer > 0) {
      this.shakeTimer = Math.max(0, this.shakeTimer - dt);
    }

    this.updatePlaying(dt);
  }

  private emitSkinTrail(dt: number, interval: number, alpha: number): void {
    this.trailAccumulator += dt;
    if (this.trailAccumulator < interval) return;

    const box = this.getPlayerVisualRect();
    const skin = this.getEquippedSkin();
    const colors = skin.trailStyle === 'prism' ? null : resolveSkinColors(skin, this.getCurrentTheme());
    let emitted = 0;

    while (this.trailAccumulator >= interval && emitted < NeonRunnerGame.MAX_TRAIL_EMITS_PER_FRAME) {
      this.trailAccumulator -= interval;
      emitted += 1;

      this.afterimages.push({
        x: box.x,
        y: box.y + box.h,
        w: box.w,
        h: box.h,
        sliding: this.player.sliding,
        alpha,
      });

      if (!colors) continue;

      const emitX = box.x + 2;
      const emitY = box.y + box.h * (0.35 + Math.random() * 0.45);

      if (skin.trailStyle === 'spark') {
        this.pushParticle({
          x: emitX,
          y: emitY,
          vx: -this.speed * 0.55 - Math.random() * 90,
          vy: (Math.random() - 0.5) * 90,
          size: 3.5 + Math.random() * 2,
          color: Math.random() < 0.5 ? colors.primary : colors.visor,
          alpha: 0.95,
          life: 0.2,
          maxLife: 0.2,
          shape: 'shard',
          rotation: Math.random() * Math.PI,
          vRot: (Math.random() - 0.5) * 14,
        });
      } else if (skin.trailStyle === 'solar') {
        this.pushParticle({
          x: emitX,
          y: emitY,
          vx: -this.speed * 0.4 - Math.random() * 50,
          vy: -15 + (Math.random() - 0.5) * 40,
          size: 4 + Math.random() * 3,
          color: Math.random() < 0.6 ? colors.primary : colors.secondary,
          alpha: 0.9,
          life: 0.26,
          maxLife: 0.26,
          shape: 'square',
          rotation: Math.random() * Math.PI,
          vRot: (Math.random() - 0.5) * 8,
        });
      } else if (skin.trailStyle === 'holo' && Math.random() < 0.65) {
        this.pushParticle({
          x: emitX,
          y: emitY,
          vx: -this.speed * 0.35,
          vy: (Math.random() - 0.5) * 24,
          size: 3 + Math.random() * 2,
          color: colors.secondary,
          alpha: 0.8,
          life: 0.28,
          maxLife: 0.28,
          shape: 'square',
          rotation: 0,
          vRot: 0,
        });
      } else if (skin.trailStyle === 'apex') {
        const palette = [colors.primary, colors.secondary, colors.visor];
        for (let i = 0; i < 2; i++) {
          this.pushParticle({
            x: emitX,
            y: box.y + box.h * (0.2 + Math.random() * 0.65),
            vx: -this.speed * 0.5 - Math.random() * 90,
            vy: (Math.random() - 0.5) * 70,
            size: 3.5 + Math.random() * 3,
            color: palette[(i + Math.floor(this.elapsedTime * 12)) % palette.length],
            alpha: 0.95,
            life: 0.3,
            maxLife: 0.3,
            shape: 'shard',
            rotation: Math.random() * Math.PI,
            vRot: (Math.random() - 0.5) * 16,
          });
        }
      }
    }

    // Drop excess backlog if low FPS hits the per-frame emit cap.
    if (this.trailAccumulator >= interval) {
      this.trailAccumulator %= interval;
    }
  }

  private updateTitleDemo(dt: number): void {
    const dx = this.speed * dt;
    this.worldScroll += dx;
    this.player.runCycle += dt * 9;
    this.emitSkinTrail(dt, 0.05, 0.35);
    this.updateParticles(dt, dx * 0.35);
    this.updateAfterimages(dt, dx);
  }

  private updatePlaying(dt: number): void {
    // 1. Constant speed per difficulty tier; smoothly glides only when crossing into a new color tier
    this.runTime += dt;
    this.updateSurpriseEvents(dt);
    const targetSpeed = this.getCurrentTheme().speed;
    if (this.speed < targetSpeed) {
      this.speed = Math.min(targetSpeed, this.speed + PHYSICS.SPEED_LERP_RATE * dt);
    }
    const dx = this.speed * dt;
    this.worldScroll += dx;
    const distanceScoreMultiplier = this.activeEvent === 'overdrive' ? 2 : 1;
    this.distanceScore += dx * PHYSICS.DISTANCE_SCORE_RATE * distanceScoreMultiplier;

    if (this.tierFlashTimer > 0) {
      this.tierFlashTimer = Math.max(0, this.tierFlashTimer - dt);
    }
    if (this.themeBlend < 1) {
      this.themeBlend = Math.min(1, this.themeBlend + dt / 0.6);
    }
    if (!this.save.seenTutorial && this.runTime > 12) {
      this.save = { ...this.save, seenTutorial: true };
      persistSaveData(this.save);
    }

    // 2. Scroll world entities leftward & update collapsible rift platforms
    for (const p of this.platforms) {
      p.x -= dx;
      if (p.collapsible && !p.collapsed && p.x <= WORLD.PLAYER_X + RIFT.COLLAPSE_TRIGGER_DIST) {
        p.collapseTimer = Math.max(0, (p.collapseTimer ?? RIFT.COLLAPSE_WARN_TIME) - dt);
        if (p.collapseTimer <= 0) {
          p.collapsed = true;
          if (!this.save.reducedMotion) {
            this.spawnBurst(p.x + p.w * 0.5, p.y + 8, RIFT.REAL_COLOR, 10, 'shard');
          }
        }
      }
    }
    for (const h of this.hazards) {
      h.x -= dx;
      if (h.bobAmp > 0) {
        h.y = h.baseY + Math.sin(this.elapsedTime * 4.6 + h.bobPhase) * h.bobAmp;
      }
    }
    for (const o of this.orbs) o.x -= dx;
    this.generatedUpToX -= dx;

    // 3. Timers (jump buffer, drop-through, invulnerability, combo decay, Rift skill cooldowns)
    if (this.dimensionCooldown > 0) {
      this.dimensionCooldown = Math.max(0, this.dimensionCooldown - dt);
    }
    if (this.dimFlashTimer > 0) {
      this.dimFlashTimer = Math.max(0, this.dimFlashTimer - dt);
    }
    if (this.dimChromaTimer > 0) {
      this.dimChromaTimer = Math.max(0, this.dimChromaTimer - dt);
    }
    if (this.gravityCooldown > 0) {
      this.gravityCooldown = Math.max(0, this.gravityCooldown - dt);
    }
    if (this.gravityFlipAnim > 0) {
      this.gravityFlipAnim = Math.max(0, this.gravityFlipAnim - dt / 0.22);
    }
    if (this.gravityWaveTimer > 0) {
      this.gravityWaveTimer = Math.max(0, this.gravityWaveTimer - dt);
    }
    if (this.gravityDir === -1) {
      this.pendingInvertedMeters += dx / RIFT.PIXELS_PER_METER;
      if (this.pendingInvertedMeters >= 20) {
        this.flushInvertedMeters(true);
      }
    }
    if (this.player.jumpBufferTimer > 0) {
      this.player.jumpBufferTimer = Math.max(0, this.player.jumpBufferTimer - dt);
    }
    if (this.player.dropThroughTimer > 0) {
      this.player.dropThroughTimer = Math.max(0, this.player.dropThroughTimer - dt);
      if (this.player.dropThroughTimer === 0) {
        this.player.dropThroughPlatformId = null;
      }
    }
    if (this.invulnTimer > 0) {
      this.invulnTimer = Math.max(0, this.invulnTimer - dt);
    }
    if (this.shieldTimer > 0) {
      this.shieldTimer = Math.max(0, this.shieldTimer - dt);
    }
    if (this.comboTimer > 0) {
      this.comboTimer = Math.max(0, this.comboTimer - dt);
      if (this.comboTimer === 0) {
        this.comboCount = 0;
        this.comboMultiplier = 1;
      }
    }

    if (this.player.sliding) {
      this.player.slideTimer = Math.max(0, this.player.slideTimer - dt);
      if (this.player.slideTimer <= 0 && !this.player.downHeld) {
        this.player.sliding = false;
      }
    }

    // 4. Vertical physics (supports both normal and inverted gravity)
    const prevY = this.player.y;
    if (!this.player.grounded) {
      let gravityScale = 1;
      const risingAwayFromSurface =
        this.gravityDir === 1 ? this.player.vy < -180 : this.player.vy > 180;
      if (
        this.player.allowJumpCut &&
        this.player.lastJumpSource === 'keyboard' &&
        !this.player.jumpHeld &&
        risingAwayFromSurface
      ) {
        gravityScale = PHYSICS.JUMP_CUT_MULTIPLIER;
      }
      this.player.vy += PHYSICS.GRAVITY * this.gravityDir * gravityScale * dt;
      this.player.y += this.player.vy * dt;
      this.player.coyoteTimer = Math.max(0, this.player.coyoteTimer - dt);
    }

    // 5. Platform collision & solid ledge mantling
    this.resolvePlatforms(prevY);

    // 6. Consume buffered jump immediately upon landing
    this.tryConsumeJumpBuffer();

    // Sync live slide filter sweep with the runner's actual slide state
    this.audio.setSlideModulation(this.player.sliding);

    // 7. Visual squash-and-stretch, trail & floating reward text
    this.player.squashX += (1 - this.player.squashX) * Math.min(1, dt * 14);
    this.player.squashY += (1 - this.player.squashY) * Math.min(1, dt * 14);
    if (this.player.grounded) {
      this.player.runCycle += dt * (this.speed / 28);
      if (this.player.sliding) {
        this.emitSlideLoopFx(dt);
      } else {
        this.slideFxAccumulator = 0;
      }
    } else {
      this.slideFxAccumulator = 0;
    }

    this.emitSkinTrail(dt, 0.036, 0.34);

    this.updateParticles(dt, dx * 0.35);
    this.updateAfterimages(dt, dx);
    this.updateFloatingTexts(dt);

    // 8. Collect orbs & process combo / shield charge rewards
    this.checkOrbPickups(dt);

    // 9. Abyss / ceiling void fall (always fatal) & hazard collisions (absorbed by Neon Shield if active)
    if (this.player.y > WORLD.ABYSS_DEATH_Y || this.player.y < RIFT.CEILING_DEATH_Y) {
      this.triggerGameOver();
      return;
    }

    const hitHazard = this.findCollidingHazard();
    if (hitHazard) {
      if (this.shieldActive) {
        this.consumeShieldOnHit(hitHazard);
      } else {
        this.triggerGameOver(hitHazard);
        return;
      }
    } else {
      this.checkNearMisses();
    }

    // 10. Story progress / mid-level comms / goal clearance, or endless tier transitions & punishment quips
    if (this.activeStoryComm) {
      this.activeStoryComm.timer = Math.max(0, this.activeStoryComm.timer - dt);
      if (this.activeStoryComm.timer === 0) {
        this.activeStoryComm = null;
      }
    }

    if (this.runMode === 'story') {
      const level = this.getCurrentStoryLevel();
      if (level) {
        const progress = this.getStoryProgress();
        for (let i = 0; i < level.midComms.length; i++) {
          if (!this.triggeredMidCommIndexes.has(i) && progress >= level.midComms[i].progress) {
            this.triggeredMidCommIndexes.add(i);
            const comm = level.midComms[i];
            this.activeStoryComm = { speaker: comm.speaker, text: comm.text, timer: 4.2, maxTimer: 4.2 };
          }
        }
        if (this.worldScroll >= this.levelGoalDistance) {
          this.triggerStoryClear(level);
          return;
        }
      }
    } else if (this.runMode === 'rift') {
      const level = this.getCurrentRiftLevel();
      if (level) {
        const progress = this.getStoryProgress();
        for (let i = 0; i < level.midComms.length; i++) {
          if (!this.triggeredMidCommIndexes.has(i) && progress >= level.midComms[i].progress) {
            this.triggeredMidCommIndexes.add(i);
            const comm = level.midComms[i];
            this.activeStoryComm = { speaker: comm.speaker, text: comm.text, timer: 4.2, maxTimer: 4.2 };
          }
        }
        if (this.worldScroll >= this.levelGoalDistance) {
          this.triggerRiftClear(level);
          return;
        }
      }
    } else {
      if (this.save.campaignCompleted) {
        this.punishmentQuipTimer -= dt;
        if (this.punishmentQuipTimer <= 0) {
          this.punishmentQuipTimer = 14;
          const isLiberated = this.save.storyEnding === 'redemption';
          const pool = isLiberated ? LIBERATED_QUIPS : PUNISHMENT_QUIPS;
          let idx = Math.floor(Math.random() * pool.length);
          if (idx === this.lastPunishmentQuipIndex) {
            idx = (idx + 1) % pool.length;
          }
          this.lastPunishmentQuipIndex = idx;
          this.activeStoryComm = {
            speaker: isLiberated ? 'LIBERATED' : 'PUNISHMENT',
            text: pool[idx],
            timer: 4.4,
            maxTimer: 4.4,
          };
        }
      }

      const currentScore = this.getScore();
      const targetTierIdx = getDifficultyIndexForScore(currentScore);
      if (targetTierIdx > this.themeIndex) {
        this.prevThemeIndex = this.themeIndex;
        this.themeIndex = targetTierIdx;
        this.themeBlend = 0;
        this.tierFlashTimer = 0.55;
        const tier = this.getCurrentTheme();
        this.audio.setBgmTier(this.themeIndex);
        this.audio.playMilestone();
        this.hooks.onMilestone(`${tier.tag} // ${tier.name} · SPEED UP`, tier.primary);
      } else if (this.themeIndex === THEMES.length - 1 && currentScore >= this.nextApexMilestone) {
        this.nextApexMilestone += PHYSICS.APEX_MILESTONE_STEP;
        this.tierFlashTimer = 0.35;
        const tier = this.getCurrentTheme();
        this.audio.playMilestone();
        this.hooks.onMilestone(`${currentScore} PTS // APEX OVERLIMIT`, tier.secondary);
      }
    }

    // 11. Cull offscreen entities & generate upcoming chunks
    this.platforms = this.platforms.filter((p) => p.x + p.w > -240);
    this.hazards = this.hazards.filter((h) => h.x + h.w > -180);
    this.orbs = this.orbs.filter((o) => !o.collected && o.x + o.radius > -120);
    this.ensureWorldGenerated();

    this.syncHud(false);
  }

  private resolvePlatforms(prevY: number): void {
    const pRect = this.getPlayerVisualRect();
    const footLeft = pRect.x + 5;
    const footRight = pRect.x + pRect.w - 5;
    const isInverted = this.gravityDir === -1;

    if (this.player.grounded) {
      const current = this.platforms.find((p) => p.id === this.player.standingPlatformId);
      if (
        current &&
        !current.collapsed &&
        isEntityActiveInDimension(current.dimension, this.dimension) &&
        Boolean(current.ceiling) === isInverted &&
        footRight > current.x &&
        footLeft < current.x + current.w
      ) {
        this.player.y = isInverted ? current.y + current.h : current.y;
        this.player.coyoteTimer = PHYSICS.COYOTE_TIME;
        return;
      }
      this.player.grounded = false;
      this.player.standingPlatformId = null;
      this.player.standingOneWay = false;
      this.player.coyoteTimer = PHYSICS.COYOTE_TIME;
      if (this.player.sliding) {
        this.player.sliding = false;
        this.player.slideTimer = 0;
      }
    }

    if (!isInverted && this.player.vy >= 0) {
      let landedPlatform: Platform | null = null;

      for (const p of this.platforms) {
        if (p.ceiling || p.collapsed || !isEntityActiveInDimension(p.dimension, this.dimension)) continue;
        if (footRight <= p.x || footLeft >= p.x + p.w) continue;
        if (p.oneWay && p.id === this.player.dropThroughPlatformId && this.player.dropThroughTimer > 0) {
          continue;
        }

        const crossedTop = prevY <= p.y + 4 && this.player.y >= p.y;
        const nearSolidLip =
          !p.oneWay &&
          footRight - p.x <= 30 &&
          this.player.y > p.y &&
          this.player.y <= p.y + PHYSICS.LEDGE_MANTLE_TOLERANCE;

        if (crossedTop || nearSolidLip) {
          if (!landedPlatform || p.y < landedPlatform.y) {
            landedPlatform = p;
          }
        }
      }

      if (landedPlatform) {
        const wasHardDrop = this.player.vy > 600;
        this.player.y = landedPlatform.y;
        this.player.vy = 0;
        this.player.grounded = true;
        this.player.standingPlatformId = landedPlatform.id;
        this.player.standingOneWay = landedPlatform.oneWay;
        this.player.coyoteTimer = PHYSICS.COYOTE_TIME;
        this.player.squashX = wasHardDrop ? 1.24 : 1.14;
        this.player.squashY = wasHardDrop ? 0.78 : 0.88;
        this.audio.playLand();
        this.spawnBurst(
          this.player.x + WORLD.PLAYER_STAND_W / 2,
          landedPlatform.y,
          landedPlatform.oneWay ? this.getCurrentTheme().rail : this.getCurrentTheme().primary,
          wasHardDrop ? 9 : 4,
          'square',
        );

        if (this.player.landSlideBuffered || (this.player.downHeld && !landedPlatform.oneWay)) {
          const src = this.player.landSlideSource;
          this.player.landSlideBuffered = false;
          if (!landedPlatform.oneWay) {
            this.enterSlide(src);
          }
        }
      }
    } else if (isInverted && this.player.vy <= 0) {
      let landedCeiling: Platform | null = null;

      for (const p of this.platforms) {
        if (!p.ceiling || p.collapsed || !isEntityActiveInDimension(p.dimension, this.dimension)) continue;
        if (footRight <= p.x || footLeft >= p.x + p.w) continue;
        if (p.oneWay && p.id === this.player.dropThroughPlatformId && this.player.dropThroughTimer > 0) {
          continue;
        }
        const surfaceY = p.y + p.h;
        const crossedBottom = prevY >= surfaceY - 4 && this.player.y <= surfaceY;
        const nearSolidLip =
          !p.oneWay &&
          footRight - p.x <= 30 &&
          this.player.y < surfaceY &&
          this.player.y >= surfaceY - PHYSICS.LEDGE_MANTLE_TOLERANCE;
        if (crossedBottom || nearSolidLip) {
          if (!landedCeiling || surfaceY > landedCeiling.y + landedCeiling.h) {
            landedCeiling = p;
          }
        }
      }

      if (landedCeiling) {
        const wasHardDrop = this.player.vy < -600;
        const surfaceY = landedCeiling.y + landedCeiling.h;
        this.player.y = surfaceY;
        this.player.vy = 0;
        this.player.grounded = true;
        this.player.standingPlatformId = landedCeiling.id;
        this.player.standingOneWay = landedCeiling.oneWay;
        this.player.coyoteTimer = PHYSICS.COYOTE_TIME;
        this.player.squashX = wasHardDrop ? 1.24 : 1.14;
        this.player.squashY = wasHardDrop ? 0.78 : 0.88;
        this.audio.playLand();
        this.spawnBurst(
          this.player.x + WORLD.PLAYER_STAND_W / 2,
          surfaceY,
          '#d473ff',
          wasHardDrop ? 9 : 4,
          'square',
        );

        if (this.player.landSlideBuffered || (this.player.downHeld && !landedCeiling.oneWay)) {
          const src = this.player.landSlideSource;
          this.player.landSlideBuffered = false;
          if (!landedCeiling.oneWay) {
            this.enterSlide(src);
          }
        }
      }
    }
  }

  public getPlayerVisualRect(): Rect {
    const w = this.player.sliding ? WORLD.PLAYER_SLIDE_W : WORLD.PLAYER_STAND_W;
    const h = this.player.sliding ? WORLD.PLAYER_SLIDE_H : WORLD.PLAYER_STAND_H;
    return {
      x: this.player.x,
      y: this.gravityDir === 1 ? this.player.y - h : this.player.y,
      w,
      h,
    };
  }

  public getPlayerHurtbox(): Rect {
    return shrinkRect(this.getPlayerVisualRect(), WORLD.HITBOX_SHRINK);
  }

  public collectOrbReward(x: number, y: number): void {
    const perks = this.getEffectivePerks();
    const mutator = this.getActiveMutator();
    const event = this.activeEvent;
    const mutatorExtraEnergy = mutator === 'double_energy' || mutator === 'root_override' ? 1 : 0;
    const mutatorExtraCombo = mutator === 'combo_hyper' ? 1 : 0;
    this.runEnergy += 1 + mutatorExtraEnergy + (event === 'orb_rush' ? 1 : 0);
    this.comboCount += 1 + mutatorExtraCombo + (event === 'combo_frenzy' ? 1 : 0);
    this.comboTimer = perks.comboWindow;
    this.comboMultiplier = Math.min(
      PHYSICS.MAX_COMBO_MULTIPLIER,
      1 + Math.floor(this.comboCount / 4),
    );

    const eventScoreMultiplier = event === 'orb_rush' ? 2 : 1;
    const gained = Math.round(
      PHYSICS.ORB_SCORE_BONUS * this.comboMultiplier * perks.orbScoreMultiplier * eventScoreMultiplier,
    );
    this.bonusScore += gained;
    this.audio.playOrb(this.comboCount - 1);

    const theme = this.getCurrentTheme();
    this.spawnBurst(x, y, theme.orb, 7, 'square');
    this.spawnFloatingText(
      x,
      y - 10,
      this.comboMultiplier > 1 ? `+${gained} x${this.comboMultiplier}` : `+${gained}`,
      theme.orb,
      this.comboMultiplier > 1 ? 1.08 : 0.95,
    );

    // Charge Neon Shield (standard 10 orbs; faster on higher-tier skins)
    this.shieldCharge += 1 + (event === 'aegis_surge' ? 1 : 0);
    if (this.shieldCharge >= perks.shieldChargeCost) {
      this.shieldCharge -= perks.shieldChargeCost;
      this.audio.playReward();
      const px = this.player.x + WORLD.PLAYER_STAND_W / 2;
      const py = this.player.y - WORLD.PLAYER_STAND_H - 12;

      if (!this.shieldActive) {
        this.shieldTimer = perks.shieldDuration;
        this.bonusScore += PHYSICS.SHIELD_BONUS_SCORE;
        this.spawnBurst(px, this.player.y - 26, theme.primary, 16, 'square');
        this.spawnRing(px, this.player.y - 26, theme.primary, 16, 0.36);
        this.spawnFloatingText(px, py, `SHIELD ${perks.shieldDuration}s +${PHYSICS.SHIELD_BONUS_SCORE}`, theme.primary, 1.25);
      } else {
        this.shieldTimer = perks.shieldDuration;
        this.bonusScore += PHYSICS.OVERCHARGE_BONUS_SCORE;
        this.spawnBurst(px, this.player.y - 26, theme.orb, 18, 'square');
        this.spawnFloatingText(px, py, `SHIELD MAX +${PHYSICS.OVERCHARGE_BONUS_SCORE}`, theme.orb, 1.3);
      }
    }
  }

  private checkOrbPickups(dt: number): void {
    const pBox = this.getPlayerVisualRect();
    const pCx = pBox.x + pBox.w / 2;
    const pCy = pBox.y + pBox.h / 2;
    const magnetRadius = this.getEffectivePerks().orbMagnetRadius;
    const pickupBox: Rect = {
      x: pBox.x - 10,
      y: pBox.y - 10,
      w: pBox.w + 20,
      h: pBox.h + 20,
    };

    for (const o of this.orbs) {
      if (o.collected) continue;
      if (!isEntityActiveInDimension(o.dimension, this.dimension)) continue;

      if (magnetRadius > 0) {
        const dx = pCx - o.x;
        const dy = pCy - o.y;
        const dist = Math.hypot(dx, dy);
        const pullRange = magnetRadius + Math.max(pBox.w, pBox.h) * 0.5 + o.radius;
        if (dist > 1 && dist <= pullRange) {
          const pullStep = Math.min(dist, (440 + magnetRadius * 5) * dt);
          o.x += (dx / dist) * pullStep;
          o.y += (dy / dist) * pullStep;
        }
      }

      const orbRect: Rect = {
        x: o.x - o.radius,
        y: o.y - o.radius,
        w: o.radius * 2,
        h: o.radius * 2,
      };
      if (rectsOverlap(pickupBox, orbRect)) {
        o.collected = true;
        this.collectOrbReward(o.x, o.y);
      }
    }
  }

  private checkNearMisses(): void {
    if (this.invulnTimer > 0) return;
    const vis = this.getPlayerVisualRect();
    const m = PHYSICS.NEAR_MISS_MARGIN;
    const grazeBox: Rect = {
      x: vis.x - m,
      y: vis.y - m,
      w: vis.w + m * 2,
      h: vis.h + m * 2,
    };
    const theme = this.getCurrentTheme();
    const nearMissBonus = this.getEffectivePerks().nearMissBonus;
    for (const h of this.hazards) {
      if (!isEntityActiveInDimension(h.dimension, this.dimension)) continue;
      if (h.graze === 'awarded') continue;
      if (h.x + h.w > vis.x) {
        if (!h.graze && rectsOverlap(grazeBox, h)) h.graze = 'pending';
      } else if (h.graze === 'pending') {
        h.graze = 'awarded';
        this.nearMissCount += 1;
        this.bonusScore += nearMissBonus;
        this.audio.playCloseCall();
        const px = vis.x + vis.w / 2;
        const py = vis.y - 8;
        this.spawnBurst(px, py + 12, theme.primary, 5, 'square');
        this.spawnFloatingText(px, py, `CLOSE CALL +${nearMissBonus}`, '#7df9ff', 1.05);
      }
    }
  }

  private findCollidingHazard(): Hazard | null {
    if (this.invulnTimer > 0) return null;
    const hurtbox = this.getPlayerHurtbox();
    for (const h of this.hazards) {
      if (!isEntityActiveInDimension(h.dimension, this.dimension)) continue;
      const hazardBox = shrinkRect({ x: h.x, y: h.y, w: h.w, h: h.h }, WORLD.HITBOX_SHRINK);
      if (rectsOverlap(hurtbox, hazardBox)) {
        return h;
      }
    }
    return null;
  }

  private consumeShieldOnHit(hazard: Hazard): void {
    this.riftTookHit = true;
    this.shieldTimer = 0;
    this.invulnTimer = PHYSICS.SHIELD_INVULN_DURATION;
    this.shakeTimer = 0.2;
    this.shakeIntensity = 7;
    this.audio.playShieldBreak();

    // Blast the collided hazard out of existence!
    const hx = hazard.x + hazard.w / 2;
    const hy = hazard.y + hazard.h / 2;
    this.hazards = this.hazards.filter((item) => item.id !== hazard.id);

    const theme = this.getCurrentTheme();
    this.spawnBurst(hx, hy, theme.hazard, 16, 'shard');
    this.spawnBurst(this.player.x + WORLD.PLAYER_STAND_W / 2, this.player.y - 26, theme.primary, 12, 'square');
    this.spawnRing(this.player.x + WORLD.PLAYER_STAND_W / 2, this.player.y - 26, theme.primary, 18, 0.32);
    this.spawnFloatingText(
      this.player.x + WORLD.PLAYER_STAND_W / 2,
      this.player.y - WORLD.PLAYER_STAND_H - 14,
      'SHIELD SAVED!',
      theme.primary,
      1.2,
    );
    this.syncHud(true);
  }

  private triggerStoryClear(level: StoryLevelDef): void {
    this.audio.stopSpeech();
    this.state = 'GAME_OVER';
    this.storyCleared = true;
    this.worldScroll = Math.max(this.worldScroll, this.levelGoalDistance);
    this.activeStoryComm = null;
    this.resetSurpriseEvents();
    this.audio.setBgmMode('menu');
    this.hitstopTimer = 0;
    this.shakeTimer = 0.18;
    this.shakeIntensity = 5;
    this.restartCooldown = PHYSICS.RESTART_COOLDOWN;
    this.player.jumpHeld = false;
    this.player.downHeld = false;

    const pBox = this.getPlayerVisualRect();
    const cx = pBox.x + pBox.w / 2;
    const cy = pBox.y + pBox.h / 2;
    const theme = this.getCurrentTheme();
    this.spawnBurst(cx, cy, theme.primary, 20, 'shard');
    this.spawnBurst(cx, cy, theme.orb, 16, 'square');
    this.spawnRing(cx, cy, theme.primary, 16, 0.36);
    this.spawnRing(cx, cy, theme.orb, 24, 0.44);
    this.audio.playMilestone();

    const firstClear = !this.save.clearedStoryLevels.includes(level.id);
    const rewardEnergy = firstClear ? level.rewardEnergy : Math.max(8, Math.round(level.rewardEnergy * 0.25));
    const clearedStoryLevels = firstClear
      ? [...this.save.clearedStoryLevels, level.id].sort((a, b) => a - b)
      : this.save.clearedStoryLevels;
    const isFinalLevel = level.id === CAMPAIGN_LEVELS[CAMPAIGN_LEVELS.length - 1].id;
    const campaignJustCompleted = isFinalLevel && !this.save.campaignCompleted;
    const campaignCompleted = this.save.campaignCompleted || isFinalLevel;

    const finalScore = this.getScore();
    const isNewBest = finalScore > this.save.bestScore;
    const nextBest = Math.max(this.save.bestScore, finalScore);
    const totalRunEnergy = this.runEnergy + rewardEnergy;
    const nextTotalEnergy = this.save.totalEnergy + totalRunEnergy;
    this.runEnergy = totalRunEnergy;

    this.save = {
      ...this.save,
      bestScore: nextBest,
      totalEnergy: nextTotalEnergy,
      clearedStoryLevels,
      campaignCompleted,
      storyEnding: this.save.storyEnding,
    };
    persistSaveData(this.save);
    this.syncHud(true);
    this.hooks.onSaveChange(this.save);

    const summary: RunSummary = {
      score: finalScore,
      energy: totalRunEnergy,
      bestScore: nextBest,
      totalEnergy: nextTotalEnergy,
      isNewBest,
      mode: 'story',
      storyLevelId: level.id,
      storyCleared: true,
      storyFirstClear: firstClear,
      storyRewardEnergy: rewardEnergy,
      campaignJustCompleted,
    };
    this.hooks.onStateChange('GAME_OVER', summary);
  }

  private triggerRiftClear(level: RiftLevelDef): void {
    this.flushInvertedMeters(false);
    this.audio.stopSpeech();
    this.state = 'GAME_OVER';
    this.riftCleared = true;
    this.worldScroll = Math.max(this.worldScroll, this.levelGoalDistance);
    this.activeStoryComm = null;
    this.resetSurpriseEvents();
    this.audio.setBgmMode('menu');
    this.hitstopTimer = 0;
    this.shakeTimer = 0.18;
    this.shakeIntensity = 5;
    this.restartCooldown = PHYSICS.RESTART_COOLDOWN;
    this.player.jumpHeld = false;
    this.player.downHeld = false;

    const pBox = this.getPlayerVisualRect();
    const cx = pBox.x + pBox.w / 2;
    const cy = pBox.y + pBox.h / 2;
    this.spawnBurst(cx, cy, RIFT.REAL_COLOR, 18, 'shard');
    this.spawnBurst(cx, cy, RIFT.VIRTUAL_COLOR, 16, 'shard');
    this.spawnRing(cx, cy, RIFT.REAL_COLOR, 18, 0.36);
    this.audio.playMilestone();

    const firstClear = !this.save.clearedRiftLevels.includes(level.id);
    const rewardEnergy = firstClear ? level.rewardEnergy : Math.max(10, Math.round(level.rewardEnergy * 0.25));
    const clearedRiftLevels = firstClear
      ? [...this.save.clearedRiftLevels, level.id].sort((a, b) => a - b)
      : this.save.clearedRiftLevels;
    const isFinalRift = level.id === RIFT_CAMPAIGN_LEVELS[RIFT_CAMPAIGN_LEVELS.length - 1].id;
    const riftCompleted = this.save.riftCompleted || isFinalRift;
    const riftNoHit = !this.riftTookHit;

    if (riftNoHit && !this.save.achievements.noHitRiftLevels.includes(level.id)) {
      this.save.achievements.noHitRiftLevels = [...this.save.achievements.noHitRiftLevels, level.id].sort(
        (a, b) => a - b,
      );
    }

    const finalScore = this.getScore();
    const isNewBest = finalScore > this.save.bestScore;
    const nextBest = Math.max(this.save.bestScore, finalScore);
    const totalRunEnergy = this.runEnergy + rewardEnergy;
    const nextTotalEnergy = this.save.totalEnergy + totalRunEnergy;
    this.runEnergy = totalRunEnergy;

    this.save = {
      ...this.save,
      bestScore: nextBest,
      totalEnergy: nextTotalEnergy,
      clearedRiftLevels,
      riftCompleted,
    };
    this.checkAndNotifyAchievements(false);
    persistSaveData(this.save);
    this.syncHud(true);
    this.hooks.onSaveChange(this.save);

    const summary: RunSummary = {
      score: finalScore,
      energy: totalRunEnergy,
      bestScore: nextBest,
      totalEnergy: nextTotalEnergy,
      isNewBest,
      mode: 'rift',
      riftLevelId: level.id,
      riftCleared: true,
      riftNoHit,
      storyFirstClear: firstClear,
      storyRewardEnergy: rewardEnergy,
    };
    this.hooks.onStateChange('GAME_OVER', summary);
  }

  private triggerGameOver(hitHazard?: Hazard | null): void {
    this.flushInvertedMeters(false);
    this.audio.stopSpeech();
    this.state = 'GAME_OVER';
    this.storyCleared = false;
    this.riftCleared = false;
    this.activeStoryComm = null;
    this.resetSurpriseEvents();
    this.audio.setBgmMode('menu');
    this.hitstopTimer = PHYSICS.HITSTOP_DURATION;
    this.shakeTimer = PHYSICS.SHAKE_DURATION;
    this.shakeIntensity = 11;
    this.restartCooldown = PHYSICS.RESTART_COOLDOWN;
    this.player.jumpHeld = false;
    this.player.downHeld = false;

    const pBox = this.getPlayerVisualRect();
    this.ragdoll = createRagdollFromPlayer(pBox, this.player.sliding, this.speed, hitHazard, this.gravityDir);
    const cx = pBox.x + pBox.w / 2;
    const cy = Math.min(WORLD.ABYSS_DEATH_Y - 24, pBox.y + pBox.h / 2);
    const theme = this.getCurrentTheme();
    this.spawnBurst(cx, cy, theme.player, 18, 'shard');
    this.spawnBurst(cx, cy, theme.hazard, 12, 'shard');
    this.spawnRing(cx, cy, theme.hazard, 12, 0.34);

    this.audio.playCrash();

    const finalScore = this.getScore();
    const isNewBest = finalScore > this.save.bestScore;
    const nextBest = Math.max(this.save.bestScore, finalScore);
    const nextTotalEnergy = this.save.totalEnergy + this.runEnergy;

    this.save = {
      ...this.save,
      bestScore: nextBest,
      totalEnergy: nextTotalEnergy,
    };
    persistSaveData(this.save);
    this.hooks.onSaveChange(this.save);

    const summary: RunSummary = {
      score: finalScore,
      energy: this.runEnergy,
      bestScore: nextBest,
      totalEnergy: nextTotalEnergy,
      isNewBest,
      mode: this.runMode,
      storyLevelId: this.currentStoryLevelId ?? undefined,
      storyCleared: false,
      riftLevelId: this.currentRiftLevelId ?? undefined,
      riftCleared: false,
    };
    this.hooks.onStateChange('GAME_OVER', summary);
  }

  private spawnFloatingText(x: number, y: number, text: string, color: string, scale = 1): void {
    this.floatingTexts.push({
      x,
      y,
      text,
      color,
      life: 0.85,
      maxLife: 0.85,
      scale,
    });
  }

  private pushParticle(pt: Particle): void {
    if (this.particles.length >= NeonRunnerGame.MAX_PARTICLES) {
      this.particles.splice(0, this.particles.length - NeonRunnerGame.MAX_PARTICLES + 1);
    }
    this.particles.push(pt);
  }

  private spawnRing(x: number, y: number, color: string, size = 12, life = 0.28): void {
    this.pushParticle({
      x,
      y,
      vx: 0,
      vy: 0,
      size,
      color,
      alpha: 1,
      life,
      maxLife: life,
      shape: 'ring',
      rotation: 0,
      vRot: 0,
    });
  }

  private spawnJumpFx(): void {
    const skin = this.getEquippedSkin();
    const colors = resolveSkinColors(skin, this.getCurrentTheme());
    const fx = this.player.x + WORLD.PLAYER_STAND_W / 2;
    const fy = this.player.y;

    if (skin.tier === 0) {
      this.spawnBurst(fx, fy, colors.primary, 8, 'square');
      return;
    }

    if (skin.tier === 1) {
      // Volt: electric pulse ring + crisp cyan/white sparks
      this.spawnRing(fx, fy - 4, colors.primary, 10, 0.22);
      this.spawnBurst(fx, fy, colors.primary, 8, 'shard');
      this.spawnBurst(fx, fy - 4, colors.visor, 4, 'square');
      return;
    }

    if (skin.tier === 2) {
      // Crimson: dual offset shockwaves + magenta/gold shards
      this.spawnRing(fx - 5, fy - 4, colors.secondary, 10, 0.24);
      this.spawnRing(fx + 3, fy - 6, colors.primary, 14, 0.28);
      this.spawnBurst(fx, fy, colors.primary, 9, 'shard');
      this.spawnBurst(fx, fy - 6, colors.secondary, 5, 'square');
      return;
    }

    if (skin.tier === 3) {
      // Solar: double corona rings + rising molten embers
      this.spawnRing(fx, fy - 4, colors.primary, 12, 0.26);
      this.spawnRing(fx, fy - 8, colors.secondary, 18, 0.34);
      this.spawnBurst(fx, fy, colors.primary, 10, 'shard');
      this.spawnBurst(fx, fy - 6, colors.secondary, 8, 'square');
      return;
    }

    if (skin.tier === 4) {
      // Ghost (tier 4): triple holographic phase rings + violet/cyan starburst
      this.spawnRing(fx, fy - 2, colors.primary, 10, 0.24);
      this.spawnRing(fx, fy - 8, colors.secondary, 16, 0.32);
      this.spawnRing(fx, fy - 14, colors.visor, 22, 0.38);
      this.spawnBurst(fx, fy, colors.primary, 12, 'shard');
      this.spawnBurst(fx, fy - 10, colors.secondary, 10, 'shard');
      return;
    }

    // Apex (tier 5): quad supernova prism rings + tri-color starburst
    this.spawnRing(fx, fy - 2, colors.primary, 10, 0.22);
    this.spawnRing(fx, fy - 8, colors.secondary, 16, 0.3);
    this.spawnRing(fx, fy - 14, colors.visor, 22, 0.38);
    this.spawnRing(fx, fy - 20, '#ffffff', 28, 0.44);
    this.spawnBurst(fx, fy, colors.primary, 12, 'shard');
    this.spawnBurst(fx, fy - 8, colors.secondary, 10, 'shard');
    this.spawnBurst(fx, fy - 14, colors.visor, 8, 'shard');
  }

  private spawnSlideStartFx(): void {
    const skin = this.getEquippedSkin();
    const colors = resolveSkinColors(skin, this.getCurrentTheme());
    const fx = this.player.x + 8;
    const fy = this.player.y - 4;

    if (skin.tier === 0) {
      this.spawnBurst(fx, fy, colors.primary, 6, 'square');
      return;
    }

    if (skin.tier === 1) {
      this.spawnRing(fx + 10, fy - 4, colors.primary, 8, 0.2);
      this.spawnBurst(fx, fy, colors.primary, 8, 'shard');
      return;
    }

    if (skin.tier === 2) {
      this.spawnRing(fx + 12, fy - 6, colors.primary, 10, 0.24);
      this.spawnBurst(fx, fy, colors.primary, 8, 'shard');
      this.spawnBurst(fx + 12, fy - 6, colors.secondary, 6, 'square');
      return;
    }

    if (skin.tier === 3) {
      this.spawnRing(fx + 14, fy - 6, colors.primary, 12, 0.26);
      this.spawnRing(fx + 6, fy - 4, colors.secondary, 8, 0.22);
      this.spawnBurst(fx, fy, colors.primary, 10, 'shard');
      this.spawnBurst(fx + 10, fy - 4, colors.secondary, 6, 'square');
      return;
    }

    if (skin.tier === 4) {
      // Ghost (tier 4): holographic phase dash wave
      this.spawnRing(fx + 16, fy - 8, colors.secondary, 12, 0.26);
      this.spawnRing(fx + 6, fy - 6, colors.primary, 18, 0.32);
      this.spawnBurst(fx, fy, colors.primary, 10, 'shard');
      this.spawnBurst(fx + 14, fy - 8, colors.secondary, 8, 'shard');
      return;
    }

    // Apex (tier 5): tri-ring rainbow supernova slide burst
    this.spawnRing(fx + 18, fy - 8, colors.primary, 12, 0.24);
    this.spawnRing(fx + 10, fy - 6, colors.secondary, 18, 0.32);
    this.spawnRing(fx + 2, fy - 4, colors.visor, 24, 0.38);
    this.spawnBurst(fx, fy, colors.primary, 10, 'shard');
    this.spawnBurst(fx + 12, fy - 6, colors.secondary, 8, 'shard');
    this.spawnBurst(fx + 20, fy - 10, colors.visor, 6, 'shard');
  }

  private emitSlideLoopFx(dt: number): void {
    const skin = this.getEquippedSkin();
    const colors = resolveSkinColors(skin, this.getCurrentTheme());
    // Fixed particles-per-second rate so 30/60/120 FPS emit the same amount per second.
    const rate = (32 + skin.tier * 6) * (skin.tier >= 3 ? 1.5 : 1);
    this.slideFxAccumulator += dt * rate;
    let emitted = 0;

    while (this.slideFxAccumulator >= 1) {
      this.slideFxAccumulator -= 1;
      const useAlt = skin.tier >= 2 && (emitted % 2 === 1 || Math.random() < 0.45);
      const shape: 'square' | 'shard' = skin.tier >= 1 && Math.random() < 0.65 ? 'shard' : 'square';
      this.pushParticle({
        x: this.player.x + 4 + Math.random() * 14,
        y: this.player.y - 2 - Math.random() * (skin.tier >= 3 ? 12 : 4),
        vx: -this.speed * (0.45 + skin.tier * 0.06) - Math.random() * 90,
        vy: -25 - Math.random() * (55 + skin.tier * 14),
        size: 3 + Math.random() * (2.5 + skin.tier * 0.6),
        color: useAlt ? colors.secondary : colors.primary,
        alpha: 0.92,
        life: 0.22 + skin.tier * 0.025,
        maxLife: 0.22 + skin.tier * 0.025,
        shape,
        rotation: Math.random() * Math.PI,
        vRot: (Math.random() - 0.5) * 14,
      });
      emitted += 1;
    }
  }

  private spawnBurst(
    x: number,
    y: number,
    color: string,
    count: number,
    shape: 'square' | 'shard',
  ): void {
    for (let i = 0; i < count; i++) {
      const angle = Math.random() * Math.PI * 2;
      const spd = shape === 'shard' ? 140 + Math.random() * 340 : 60 + Math.random() * 160;
      const maxLife = shape === 'shard' ? 0.38 + Math.random() * 0.32 : 0.22 + Math.random() * 0.18;
      this.pushParticle({
        x,
        y,
        vx: Math.cos(angle) * spd,
        vy: Math.sin(angle) * spd - (shape === 'shard' ? 90 : 35),
        size: shape === 'shard' ? 5 + Math.random() * 6 : 3 + Math.random() * 3.5,
        color,
        alpha: 1,
        life: maxLife,
        maxLife,
        shape,
        rotation: Math.random() * Math.PI * 2,
        vRot: (Math.random() - 0.5) * 14,
      });
    }
  }

  private updateParticles(dt: number, scrollDx = 0): void {
    for (const pt of this.particles) {
      pt.life -= dt;
      if (pt.shape === 'ring') {
        pt.size += dt * 320;
        pt.alpha = Math.max(0, pt.life / pt.maxLife);
      } else {
        pt.x += pt.vx * dt - scrollDx;
        pt.y += pt.vy * dt;
        pt.vy += 680 * dt;
        pt.rotation += pt.vRot * dt;
        pt.alpha = Math.max(0, pt.life / pt.maxLife);
      }
    }
    this.particles = this.particles.filter((pt) => pt.life > 0);
    if (this.particles.length > NeonRunnerGame.MAX_PARTICLES) {
      this.particles.splice(0, this.particles.length - NeonRunnerGame.MAX_PARTICLES);
    }
  }

  private updateAfterimages(dt: number, scrollDx = 0): void {
    for (const img of this.afterimages) {
      img.x -= scrollDx;
      img.alpha -= dt * 2.1;
    }
    this.afterimages = this.afterimages.filter((img) => img.alpha > 0.02);
  }

  private updateFloatingTexts(dt: number): void {
    for (const ft of this.floatingTexts) {
      ft.life -= dt;
      ft.y -= dt * 42;
    }
    this.floatingTexts = this.floatingTexts.filter((ft) => ft.life > 0);
  }

  private syncHud(force: boolean): void {
    const score = this.getScore();
    const shieldTenths = Math.ceil(this.shieldTimer * 10);
    const tier = this.getCurrentTheme();
    const perks = this.getEffectivePerks();
    const storyPct = Math.floor(this.getStoryProgress() * 100);
    const dimCdT = Math.ceil(this.dimensionCooldown * 20);
    const gravCdT = Math.ceil(this.gravityCooldown * 20);
    const key = `${score}|${this.runEnergy}|${this.shieldCharge}|${perks.shieldChargeCost}|${shieldTenths}|${this.comboMultiplier}|${tier.level}|${this.runMode}|${this.currentStoryLevelId ?? 0}|${this.currentRiftLevelId ?? 0}|${storyPct}|${this.dimension}|${dimCdT}|${this.gravityDir}|${gravCdT}`;
    if (force || key !== this.lastHudKey) {
      this.lastHudKey = key;
      this.hooks.onHudUpdate({
        score,
        energy: this.runEnergy,
        bestScore: Math.max(this.save.bestScore, score),
        shieldCharge: this.shieldCharge,
        shieldChargeCost: perks.shieldChargeCost,
        shieldActive: this.shieldActive,
        shieldTimer: this.shieldTimer,
        shieldDuration: perks.shieldDuration,
        comboMultiplier: this.comboMultiplier,
        difficultyTag: tier.tag,
        difficultyColor: tier.primary,
        mode: this.runMode,
        storyLevelId: this.currentStoryLevelId,
        storyProgress: this.getStoryProgress(),
        punishmentLoop: this.isPunishmentLoop(),
        liberatedLoop: this.isLiberatedLoop(),
        riftLevelId: this.currentRiftLevelId,
        dimension: this.dimension,
        dimensionCooldown: this.dimensionCooldown,
        dimensionCooldownMax: RIFT.DIM_COOLDOWN,
        gravityDir: this.gravityDir,
        gravityCooldown: this.gravityCooldown,
        gravityCooldownMax: RIFT.GRAVITY_COOLDOWN,
        canDimensionSwitch: this.riftAbilities.dimension,
        canGravityFlip: this.riftAbilities.gravity,
      });
    }
  }
}
