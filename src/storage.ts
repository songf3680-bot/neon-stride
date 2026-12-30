import { createDefaultAchievementStats, VALID_ACHIEVEMENT_IDS } from './achievements.ts';
import { CAMPAIGN_LEVELS } from './campaign.ts';
import { isValidSkinId } from './skins.ts';
import type {
  AchievementId,
  AchievementStats,
  AlignmentAxis,
  SaveData,
  SkinId,
  StoryBuffKind,
  StoryEnding,
} from './types.ts';

const STORAGE_KEY = 'neon_stride_save_v1';
const MAX_STORY_LEVEL = CAMPAIGN_LEVELS.length;
const MAX_RIFT_LEVEL = 5;

const DEFAULT_SAVE: SaveData = {
  bestScore: 0,
  totalEnergy: 0,
  muted: false,
  unlockedSkins: ['default'],
  equippedSkin: 'default',
  seenTutorial: false,
  clearedStoryLevels: [],
  campaignCompleted: false,
  storyEnding: null,
  seenPrologue: false,
  storyChoices: {},
  pendingStoryBuff: null,
  clearedRiftLevels: [],
  riftCompleted: false,
  reducedMotion: false,
  achievements: createDefaultAchievementStats(),
};

function sanitizeUnlockedSkins(raw: unknown): SkinId[] {
  const result = new Set<SkinId>(['default']);
  if (Array.isArray(raw)) {
    for (const item of raw) {
      if (isValidSkinId(item)) {
        result.add(item);
      }
    }
  }
  return Array.from(result);
}

function sanitizeClearedStoryLevels(raw: unknown): number[] {
  const result = new Set<number>();
  if (Array.isArray(raw)) {
    for (const item of raw) {
      if (typeof item === 'number' && Number.isInteger(item) && item >= 1 && item <= MAX_STORY_LEVEL) {
        result.add(item);
      }
    }
  }
  return Array.from(result).sort((a, b) => a - b);
}

function sanitizeStoryChoices(raw: unknown): Record<string, AlignmentAxis> {
  const result: Record<string, AlignmentAxis> = {};
  if (raw && typeof raw === 'object' && !Array.isArray(raw)) {
    for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
      if ((v === 'humanity' || v === 'vengeance') && k.length > 0 && k.length <= 64) {
        result[k] = v;
      }
    }
  }
  return result;
}

function sanitizeLevelIds(raw: unknown, maxLevel: number): number[] {
  const result = new Set<number>();
  if (Array.isArray(raw)) {
    for (const item of raw) {
      if (typeof item === 'number' && Number.isInteger(item) && item >= 1 && item <= maxLevel) {
        result.add(item);
      }
    }
  }
  return Array.from(result).sort((a, b) => a - b);
}

function sanitizeAchievements(raw: unknown): AchievementStats {
  const base = createDefaultAchievementStats();
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return base;
  const obj = raw as Partial<AchievementStats>;
  const nonNegInt = (v: unknown) =>
    typeof v === 'number' && Number.isFinite(v) && v >= 0 ? Math.floor(v) : 0;
  const nonNegNum = (v: unknown) =>
    typeof v === 'number' && Number.isFinite(v) && v >= 0 ? v : 0;
  const unlockedSet = new Set<AchievementId>();
  if (Array.isArray(obj.unlocked)) {
    for (const id of obj.unlocked) {
      if (VALID_ACHIEVEMENT_IDS.has(id as AchievementId)) {
        unlockedSet.add(id as AchievementId);
      }
    }
  }
  return {
    totalShifts: nonNegInt(obj.totalShifts),
    totalFlips: nonNegInt(obj.totalFlips),
    invertedMeters: nonNegNum(obj.invertedMeters),
    bestPerfectShiftStreak: nonNegInt(obj.bestPerfectShiftStreak),
    noHitRiftLevels: sanitizeLevelIds(obj.noHitRiftLevels, MAX_RIFT_LEVEL),
    unlocked: Array.from(unlockedSet),
  };
}

function createFreshSave(): SaveData {
  return {
    ...DEFAULT_SAVE,
    unlockedSkins: ['default'],
    clearedStoryLevels: [],
    storyChoices: {},
    clearedRiftLevels: [],
    achievements: createDefaultAchievementStats(),
  };
}

export function loadSaveData(): SaveData {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return createFreshSave();
    const parsed = JSON.parse(raw) as Partial<SaveData>;
    const unlockedSkins = sanitizeUnlockedSkins(parsed.unlockedSkins);
    const equippedSkin =
      isValidSkinId(parsed.equippedSkin) && unlockedSkins.includes(parsed.equippedSkin)
        ? parsed.equippedSkin
        : 'default';

    const bestScore =
      typeof parsed.bestScore === 'number' && Number.isFinite(parsed.bestScore) && parsed.bestScore >= 0
        ? Math.floor(parsed.bestScore)
        : 0;
    const clearedStoryLevels = sanitizeClearedStoryLevels(parsed.clearedStoryLevels);
    const campaignCompleted = Boolean(parsed.campaignCompleted) || clearedStoryLevels.includes(MAX_STORY_LEVEL);
    const storyEnding: StoryEnding | null =
      parsed.storyEnding === 'revenge' || parsed.storyEnding === 'redemption'
        ? parsed.storyEnding
        : campaignCompleted
          ? 'revenge'
          : null;
    const seenPrologue = typeof parsed.seenPrologue === 'boolean' ? parsed.seenPrologue : clearedStoryLevels.length > 0;
    const storyChoices = sanitizeStoryChoices(parsed.storyChoices);
    const pendingStoryBuff: StoryBuffKind | null =
      parsed.pendingStoryBuff === 'start_shield' ||
      parsed.pendingStoryBuff === 'magnet_boost' ||
      parsed.pendingStoryBuff === 'charge_boost'
        ? parsed.pendingStoryBuff
        : null;
    const clearedRiftLevels = sanitizeLevelIds(parsed.clearedRiftLevels, MAX_RIFT_LEVEL);
    const riftCompleted = Boolean(parsed.riftCompleted) || clearedRiftLevels.includes(MAX_RIFT_LEVEL);
    const reducedMotion = Boolean(parsed.reducedMotion);
    const achievements = sanitizeAchievements(parsed.achievements);

    return {
      bestScore,
      totalEnergy: typeof parsed.totalEnergy === 'number' && Number.isFinite(parsed.totalEnergy) && parsed.totalEnergy >= 0
        ? Math.floor(parsed.totalEnergy)
        : 0,
      muted: Boolean(parsed.muted),
      unlockedSkins,
      equippedSkin,
      seenTutorial: typeof parsed.seenTutorial === 'boolean' ? parsed.seenTutorial : bestScore > 0,
      clearedStoryLevels,
      campaignCompleted,
      storyEnding,
      seenPrologue,
      storyChoices,
      pendingStoryBuff,
      clearedRiftLevels,
      riftCompleted,
      reducedMotion,
      achievements,
    };
  } catch {
    return createFreshSave();
  }
}

export function persistSaveData(data: SaveData): void {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(data));
  } catch {
    // Ignore storage quota / private-mode restrictions so gameplay never breaks.
  }
}
