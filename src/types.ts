export type GameState = 'TITLE' | 'PLAYING' | 'PAUSED' | 'GAME_OVER';

export type RunMode = 'endless' | 'story' | 'rift' | 'rift_endless';

export type Dimension = 'real' | 'virtual';

export type GravityDir = 1 | -1;

export type StoryEnding = 'revenge' | 'redemption';

export type AlignmentAxis = 'humanity' | 'vengeance';

export type StoryBuffKind = 'start_shield' | 'magnet_boost' | 'charge_boost';

export type SkinId = 'default' | 'volt' | 'emerald' | 'crimson' | 'frost' | 'solar' | 'ghost' | 'apex';

export type InputSource = 'keyboard' | 'touch';

export type InputReleaseReason = 'user' | 'system';

export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface Platform {
  id: number;
  x: number;
  y: number;
  w: number;
  h: number;
  /** Floating one-way rails allow jumping up through them and pressing Down to drop through. */
  oneWay: boolean;
  tier: 0 | 1 | 2;
  /** v1.6 Dual-Dimension tag (undefined or 'both' = active in both dimensions). */
  dimension?: Dimension | 'both';
  /** v1.6 Ceiling track (player lands on bottom edge when gravityDir === -1). */
  ceiling?: boolean;
  /** v1.6 Collapsible track: warns then vanishes when approached. */
  collapsible?: boolean;
  collapseTimer?: number;
  collapsed?: boolean;
}

export type HazardKind =
  | 'spike'
  | 'barrier'
  | 'laser_low'
  | 'drone'
  | 'saw'
  | 'flame_vent'
  | 'tesla'
  | 'pendulum';

/** Hazards that must be cleared by sliding underneath rather than jumping over. */
export function isOverheadHazard(kind: HazardKind): boolean {
  return kind === 'laser_low' || kind === 'drone' || kind === 'tesla' || kind === 'pendulum';
}

export interface Hazard {
  id: number;
  kind: HazardKind;
  x: number;
  y: number;
  w: number;
  h: number;
  /** Optional subtle vertical bobbing for drones (purely visual + gentle oscillation). */
  baseY: number;
  bobAmp: number;
  bobPhase: number;
  /** v1.6 Dual-Dimension tag (undefined or 'both' = active in both dimensions). */
  dimension?: Dimension | 'both';
  /** v1.6 Ceiling-mounted hazard for inverted gravity gameplay. */
  ceiling?: boolean;
}

export interface EnergyOrb {
  id: number;
  x: number;
  y: number;
  radius: number;
  collected: boolean;
  /** v1.6 Dual-Dimension tag (undefined or 'both' = active in both dimensions). */
  dimension?: Dimension | 'both';
}

export interface Particle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  size: number;
  color: string;
  alpha: number;
  life: number;
  maxLife: number;
  shape: 'square' | 'shard' | 'ring';
  rotation: number;
  vRot: number;
}

export interface FloatingText {
  x: number;
  y: number;
  text: string;
  color: string;
  life: number;
  maxLife: number;
  scale: number;
}

export interface Afterimage {
  x: number;
  y: number;
  w: number;
  h: number;
  sliding: boolean;
  alpha: number;
}

export interface ThemePalette {
  level: 1 | 2 | 3 | 4;
  name: string;
  tag: string;
  minScore: number;
  /** Constant run speed maintained throughout this difficulty tier. */
  speed: number;
  /** Synthwave BGM tempo for this difficulty tier. */
  bgmBpm: number;
  /** Scales runway spacing per difficulty tier (lower = punchier tempo, still physics-safe). */
  paceFactor: number;
  bgTop: string;
  bgBottom: string;
  grid: string;
  horizon: string;
  primary: string;
  secondary: string;
  rail: string;
  hazard: string;
  orb: string;
  player: string;
}

export type AchievementId =
  | 'first_shift'
  | 'first_flip'
  | 'space_walker'
  | 'zero_g_master'
  | 'perfect_shift'
  | 'rift_master';

export interface AchievementStats {
  totalShifts: number;
  totalFlips: number;
  invertedMeters: number;
  bestPerfectShiftStreak: number;
  noHitRiftLevels: number[];
  unlocked: AchievementId[];
}

export interface SaveData {
  bestScore: number;
  totalEnergy: number;
  muted: boolean;
  unlockedSkins: SkinId[];
  equippedSkin: SkinId;
  seenTutorial: boolean;
  clearedStoryLevels: number[];
  campaignCompleted: boolean;
  storyEnding: StoryEnding | null;
  seenPrologue: boolean;
  storyChoices: Record<string, AlignmentAxis>;
  pendingStoryBuff: StoryBuffKind | null;
  clearedRiftLevels: number[];
  riftCompleted: boolean;
  reducedMotion: boolean;
  achievements: AchievementStats;
}

export interface RunSummary {
  score: number;
  energy: number;
  bestScore: number;
  totalEnergy: number;
  isNewBest: boolean;
  mode?: RunMode;
  storyLevelId?: number;
  storyCleared?: boolean;
  storyFirstClear?: boolean;
  storyRewardEnergy?: number;
  campaignJustCompleted?: boolean;
  riftLevelId?: number;
  riftCleared?: boolean;
  riftNoHit?: boolean;
}

export const WORLD = {
  MIN_VIEW_WIDTH: 860,
  MIN_VIEW_HEIGHT: 440,
  GROUND_Y: 368,
  GROUND_THICKNESS: 72,
  TIER1_Y: 286,
  TIER2_Y: 204,
  RAIL_THICKNESS: 14,
  ABYSS_DEATH_Y: 500,
  PLAYER_X: 156,
  PLAYER_STAND_W: 32,
  PLAYER_STAND_H: 52,
  PLAYER_SLIDE_W: 44,
  PLAYER_SLIDE_H: 26,
  /** Total hitbox shrinkage ratio (18% smaller than visual outline for fair near-misses). */
  HITBOX_SHRINK: 0.18,
} as const;

export const PHYSICS = {
  BASE_SPEED: 365,
  MAX_SPEED: 575,
  /** Smoothly glides speed into the next tier's constant speed on color shift (px/s^2). */
  SPEED_LERP_RATE: 100,
  GRAVITY: 2500,
  JUMP_VELOCITY: -785,
  JUMP_CUT_MULTIPLIER: 2.6,
  FAST_FALL_VELOCITY: 960,
  DROP_THROUGH_VELOCITY: 430,
  DROP_THROUGH_DURATION: 0.22,
  COYOTE_TIME: 0.1,
  JUMP_BUFFER_TIME: 0.12,
  MOBILE_SLIDE_DURATION: 0.42,
  KEYBOARD_MIN_SLIDE_DURATION: 0.34,
  LEDGE_MANTLE_TOLERANCE: 18,
  HITSTOP_DURATION: 0.065,
  SHAKE_DURATION: 0.28,
  RESTART_COOLDOWN: 0.35,
  DISTANCE_SCORE_RATE: 0.04,
  ORB_SCORE_BONUS: 15,
  SHIELD_CHARGE_COST: 10,
  SHIELD_DURATION: 12,
  SHIELD_WARN_TIME: 2.5,
  SHIELD_BONUS_SCORE: 100,
  OVERCHARGE_BONUS_SCORE: 200,
  SHIELD_INVULN_DURATION: 0.95,
  COMBO_WINDOW: 2.6,
  MAX_COMBO_MULTIPLIER: 4,
  NEAR_MISS_BONUS: 30,
  NEAR_MISS_MARGIN: 10,
  APEX_MILESTONE_STEP: 1000,
} as const;

/** v1.6 Dimensional Rift constants (separate from locked WORLD/PHYSICS). */
export const RIFT = {
  CEILING_Y: 76,
  CEILING_THICKNESS: 42,
  CEILING_DEATH_Y: -72,
  DIM_COOLDOWN: 0.6,
  GRAVITY_COOLDOWN: 1.0,
  COLLAPSE_WARN_TIME: 1.1,
  COLLAPSE_TRIGGER_DIST: 340,
  PERFECT_SHIFT_LOOKAHEAD: 155,
  PERFECT_SHIFT_BONUS: 25,
  PIXELS_PER_METER: 24,
  REAL_COLOR: '#00f0ff',
  VIRTUAL_COLOR: '#ff2a5f',
} as const;

/**
 * Color-coded difficulty tiers: each palette shift signals a concrete step-up
 * in speed, obstacle rhythm, and unlocked track patterns.
 */
export const THEMES: readonly ThemePalette[] = [
  {
    level: 1,
    name: 'CYAN SECTOR',
    tag: 'LV.1',
    minScore: 0,
    speed: 365,
    bgmBpm: 112,
    paceFactor: 1.0,
    bgTop: '#060a18',
    bgBottom: '#101936',
    grid: 'rgba(0, 240, 255, 0.15)',
    horizon: '#00d4ff',
    primary: '#00f0ff',
    secondary: '#3b82f6',
    rail: '#66f7ff',
    hazard: '#ff3366',
    orb: '#ffe64d',
    player: '#00f6ff',
  },
  {
    level: 2,
    name: 'VIOLET SURGE',
    tag: 'LV.2',
    minScore: 800,
    speed: 430,
    bgmBpm: 120,
    paceFactor: 0.93,
    bgTop: '#120724',
    bgBottom: '#261148',
    grid: 'rgba(196, 92, 255, 0.18)',
    horizon: '#d946ef',
    primary: '#d473ff',
    secondary: '#3dff9e',
    rail: '#e8a8ff',
    hazard: '#ff3d7f',
    orb: '#fff066',
    player: '#70ffc0',
  },
  {
    level: 3,
    name: 'SOLAR OVERDRIVE',
    tag: 'LV.3',
    minScore: 1800,
    speed: 500,
    bgmBpm: 128,
    paceFactor: 0.87,
    bgTop: '#1c0a06',
    bgBottom: '#3a160c',
    grid: 'rgba(255, 145, 36, 0.18)',
    horizon: '#ff6b2b',
    primary: '#ff9f2e',
    secondary: '#00e5ff',
    rail: '#ffc26b',
    hazard: '#ff244c',
    orb: '#72f8ff',
    player: '#ffcf56',
  },
  {
    level: 4,
    name: 'CRIMSON APEX',
    tag: 'LV.4',
    minScore: 3000,
    speed: 575,
    bgmBpm: 136,
    paceFactor: 0.82,
    bgTop: '#1f040b',
    bgBottom: '#420818',
    grid: 'rgba(255, 48, 92, 0.22)',
    horizon: '#ff1f5a',
    primary: '#ff3b6b',
    secondary: '#ffe047',
    rail: '#ff7a9c',
    hazard: '#ff5c33',
    orb: '#7df9ff',
    player: '#fff066',
  },
];
