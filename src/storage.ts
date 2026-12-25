import { isValidSkinId } from './skins.ts';
import type { SaveData, SkinId } from './types.ts';

const STORAGE_KEY = 'neon_stride_save_v1';

const DEFAULT_SAVE: SaveData = {
  bestScore: 0,
  totalEnergy: 0,
  muted: false,
  unlockedSkins: ['default'],
  equippedSkin: 'default',
  seenTutorial: false,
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

export function loadSaveData(): SaveData {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return { ...DEFAULT_SAVE, unlockedSkins: ['default'] };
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

    return {
      bestScore,
      totalEnergy: typeof parsed.totalEnergy === 'number' && Number.isFinite(parsed.totalEnergy) && parsed.totalEnergy >= 0
        ? Math.floor(parsed.totalEnergy)
        : 0,
      muted: Boolean(parsed.muted),
      unlockedSkins,
      equippedSkin,
      seenTutorial: typeof parsed.seenTutorial === 'boolean' ? parsed.seenTutorial : bestScore > 0,
    };
  } catch {
    return { ...DEFAULT_SAVE, unlockedSkins: ['default'] };
  }
}

export function persistSaveData(data: SaveData): void {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(data));
  } catch {
    // Ignore storage quota / private-mode restrictions so gameplay never breaks.
  }
}
