import type { AchievementId, AchievementStats } from './types.ts';

export interface AchievementDef {
  id: AchievementId;
  title: string;
  desc: string;
  target: number;
  unit: string;
}

export const ACHIEVEMENTS: readonly AchievementDef[] = [
  {
    id: 'first_shift',
    title: '初次穿越',
    desc: '首次切换维度',
    target: 1,
    unit: '次',
  },
  {
    id: 'first_flip',
    title: '逆转世界',
    desc: '首次反转重力',
    target: 1,
    unit: '次',
  },
  {
    id: 'space_walker',
    title: '空间行者',
    desc: '累计切换维度 100 次',
    target: 100,
    unit: '次',
  },
  {
    id: 'zero_g_master',
    title: '失重大师',
    desc: '倒置状态累计奔跑 1000 米',
    target: 1000,
    unit: '米',
  },
  {
    id: 'perfect_shift',
    title: '完美穿梭',
    desc: '连续完成 10 次有效避障切换',
    target: 10,
    unit: '连击',
  },
  {
    id: 'rift_master',
    title: '维度主宰',
    desc: '无伤通过全部 5 关「维度裂缝」章节',
    target: 5,
    unit: '关',
  },
];

export const VALID_ACHIEVEMENT_IDS = new Set<AchievementId>(ACHIEVEMENTS.map((a) => a.id));

export function createDefaultAchievementStats(): AchievementStats {
  return {
    totalShifts: 0,
    totalFlips: 0,
    invertedMeters: 0,
    bestPerfectShiftStreak: 0,
    noHitRiftLevels: [],
    unlocked: [],
  };
}

export function getAchievementProgressValue(def: AchievementDef, stats: AchievementStats): number {
  switch (def.id) {
    case 'first_shift':
      return Math.min(1, stats.totalShifts);
    case 'first_flip':
      return Math.min(1, stats.totalFlips);
    case 'space_walker':
      return Math.min(def.target, stats.totalShifts);
    case 'zero_g_master':
      return Math.min(def.target, Math.floor(stats.invertedMeters));
    case 'perfect_shift':
      return Math.min(def.target, stats.bestPerfectShiftStreak);
    case 'rift_master':
      return Math.min(def.target, stats.noHitRiftLevels.length);
  }
}

export function evaluateAchievementUnlocks(stats: AchievementStats): AchievementId[] {
  const newlyUnlocked: AchievementId[] = [];
  const have = new Set<AchievementId>(stats.unlocked);

  for (const def of ACHIEVEMENTS) {
    if (have.has(def.id)) continue;
    if (getAchievementProgressValue(def, stats) >= def.target) {
      have.add(def.id);
      newlyUnlocked.push(def.id);
    }
  }

  if (newlyUnlocked.length > 0) {
    stats.unlocked = Array.from(have);
  }
  return newlyUnlocked;
}
