export type GameState = 'TITLE' | 'PLAYING' | 'PAUSED' | 'GAME_OVER';

export type InputSource = 'keyboard' | 'touch';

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
}

export type HazardKind = 'spike' | 'barrier' | 'laser_low' | 'drone';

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
}

export interface EnergyOrb {
  id: number;
  x: number;
  y: number;
  radius: number;
  collected: boolean;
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
  maxScore: number;
  minSpeed: number;
  maxSpeed: number;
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

export interface SaveData {
  bestScore: number;
  totalEnergy: number;
  muted: boolean;
}

export interface RunSummary {
  score: number;
  energy: number;
  bestScore: number;
  totalEnergy: number;
  isNewBest: boolean;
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
  MAX_SPEED: 680,
  /** Smoothly accelerates speed toward the active difficulty tier target (px/s^2). */
  SPEED_LERP_RATE: 110,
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
  APEX_MILESTONE_STEP: 1000,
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
    maxScore: 800,
    minSpeed: 365,
    maxSpeed: 435,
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
    maxScore: 1800,
    minSpeed: 435,
    maxSpeed: 515,
    paceFactor: 0.92,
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
    maxScore: 3000,
    minSpeed: 515,
    maxSpeed: 600,
    paceFactor: 0.86,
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
    maxScore: 4800,
    minSpeed: 600,
    maxSpeed: 680,
    paceFactor: 0.81,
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
