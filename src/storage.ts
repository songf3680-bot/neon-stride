import { CAMPAIGN_LEVELS } from './campaign.ts';
import { isValidSkinId } from './skins.ts';
import type { AlignmentAxis, SaveData, SkinId, StoryBuffKind, StoryEnding } from './types.ts';

const STORAGE_KEY = 'neon_stride_save_v1';
const MAX_STORY_LEVEL = CAMPAIGN_LEVELS.length;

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

export function loadSaveData(): SaveData {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return { ...DEFAULT_SAVE, unlockedSkins: ['default'], clearedStoryLevels: [], storyChoices: {} };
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
    };
  } catch {
    return { ...DEFAULT_SAVE, unlockedSkins: ['default'], clearedStoryLevels: [], storyChoices: {} };
  }
}

export function persistSaveData(data: SaveData): void {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(data));
  } catch {
    // Ignore storage quota / private-mode restrictions so gameplay never breaks.
  }
}
