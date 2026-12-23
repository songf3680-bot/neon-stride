import type { SaveData } from './types.ts';

const STORAGE_KEY = 'neon_stride_save_v1';

const DEFAULT_SAVE: SaveData = {
  bestScore: 0,
  totalEnergy: 0,
  muted: false,
};

export function loadSaveData(): SaveData {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return { ...DEFAULT_SAVE };
    const parsed = JSON.parse(raw) as Partial<SaveData>;
    return {
      bestScore: typeof parsed.bestScore === 'number' && Number.isFinite(parsed.bestScore) && parsed.bestScore >= 0
        ? Math.floor(parsed.bestScore)
        : 0,
      totalEnergy: typeof parsed.totalEnergy === 'number' && Number.isFinite(parsed.totalEnergy) && parsed.totalEnergy >= 0
        ? Math.floor(parsed.totalEnergy)
        : 0,
      muted: Boolean(parsed.muted),
    };
  } catch {
    return { ...DEFAULT_SAVE };
  }
}

export function persistSaveData(data: SaveData): void {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(data));
  } catch {
    // Ignore storage quota / private-mode restrictions so gameplay never breaks.
  }
}
