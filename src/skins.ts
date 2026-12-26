import { PHYSICS, type SkinId, type ThemePalette } from './types.ts';

export type SkinTrailStyle = 'prism' | 'spark' | 'dual' | 'solar' | 'holo' | 'apex';

export interface SkinPerks {
  /** Extra orb magnetic pull radius in world px (0 = standard pickup). */
  orbMagnetRadius: number;
  /** Combo retention window in seconds. */
  comboWindow: number;
  /** Bonus score awarded per safe near-miss graze. */
  nearMissBonus: number;
  /** Orbs required to charge Neon Shield. */
  shieldChargeCost: number;
  /** Active Neon Shield duration in seconds. */
  shieldDuration: number;
  /** Free Neon Shield duration granted on run start (0 = none). */
  startShieldDuration: number;
  /** Multiplier applied to orb pickup score. */
  orbScoreMultiplier: number;
}

export interface SkinDef {
  id: SkinId;
  tier: 0 | 1 | 2 | 3 | 4 | 5;
  rarity: string;
  name: string;
  code: string;
  tag: string;
  skillTitle: string;
  skillDesc: string;
  cost: number;
  /** Story level that must be cleared before this skin can be purchased (0 = available immediately). */
  requiredStoryLevel: number;
  /** Primary outline/glow color; null means follow active difficulty theme color. */
  primary: string | null;
  secondary: string | null;
  bodyFill: string;
  visor: string;
  trailStyle: SkinTrailStyle;
  perks: SkinPerks;
}

export const SKINS: readonly SkinDef[] = [
  {
    id: 'default',
    tier: 0,
    rarity: '标准',
    name: '棱镜原型',
    code: 'PRISM-01',
    tag: '随色区自适应霓虹',
    skillTitle: '标准均衡',
    skillDesc: '经典跳铲手感与基础霓虹光粒',
    cost: 0,
    requiredStoryLevel: 0,
    primary: null,
    secondary: null,
    bodyFill: '#071c2b',
    visor: '#ffffff',
    trailStyle: 'prism',
    perks: {
      orbMagnetRadius: 0,
      comboWindow: PHYSICS.COMBO_WINDOW,
      nearMissBonus: PHYSICS.NEAR_MISS_BONUS,
      shieldChargeCost: PHYSICS.SHIELD_CHARGE_COST,
      shieldDuration: PHYSICS.SHIELD_DURATION,
      startShieldDuration: 0,
      orbScoreMultiplier: 1,
    },
  },
  {
    id: 'volt',
    tier: 1,
    rarity: '进阶',
    name: '电弧突击',
    code: 'VOLT-X',
    tag: '电弧环跳 · 锯齿电火花滑铲',
    skillTitle: '磁力吸能',
    skillDesc: '吸附附近光粒（+32px 磁吸）',
    cost: 40,
    requiredStoryLevel: 0,
    primary: '#38f9ff',
    secondary: '#93ffea',
    bodyFill: '#061a2c',
    visor: '#e6ffff',
    trailStyle: 'spark',
    perks: {
      orbMagnetRadius: 32,
      comboWindow: PHYSICS.COMBO_WINDOW,
      nearMissBonus: PHYSICS.NEAR_MISS_BONUS,
      shieldChargeCost: PHYSICS.SHIELD_CHARGE_COST,
      shieldDuration: PHYSICS.SHIELD_DURATION,
      startShieldDuration: 0,
      orbScoreMultiplier: 1,
    },
  },
  {
    id: 'emerald',
    tier: 1,
    rarity: '稀有',
    name: '翡翠疾风',
    code: 'VORTEX-7',
    tag: '旋风脉冲跳 · 翠绿风刃滑铲',
    skillTitle: '疾风连击',
    skillDesc: '连击维持 3.4s · 光粒得分 ×1.1',
    cost: 150,
    requiredStoryLevel: 2,
    primary: '#22f59e',
    secondary: '#a8ff60',
    bodyFill: '#06241b',
    visor: '#eafff5',
    trailStyle: 'spark',
    perks: {
      orbMagnetRadius: 0,
      comboWindow: 3.4,
      nearMissBonus: PHYSICS.NEAR_MISS_BONUS,
      shieldChargeCost: PHYSICS.SHIELD_CHARGE_COST,
      shieldDuration: PHYSICS.SHIELD_DURATION,
      startShieldDuration: 0,
      orbScoreMultiplier: 1.1,
    },
  },
  {
    id: 'crimson',
    tier: 2,
    rarity: '稀有',
    name: '绯红幻影',
    code: 'CRIMSON',
    tag: '双环错位跳 · 双色光刃滑铲',
    skillTitle: '狂热连击',
    skillDesc: '连击 3.8s · 擦边奖励翻倍 +60',
    cost: 320,
    requiredStoryLevel: 4,
    primary: '#ff2e97',
    secondary: '#ffe066',
    bodyFill: '#240819',
    visor: '#fff2b3',
    trailStyle: 'dual',
    perks: {
      orbMagnetRadius: 0,
      comboWindow: 3.8,
      nearMissBonus: 60,
      shieldChargeCost: PHYSICS.SHIELD_CHARGE_COST,
      shieldDuration: PHYSICS.SHIELD_DURATION,
      startShieldDuration: 0,
      orbScoreMultiplier: 1,
    },
  },
  {
    id: 'frost',
    tier: 2,
    rarity: '史诗',
    name: '极寒零度',
    code: 'ZERO-K',
    tag: '冰晶双环跳 · 寒霜晶屑滑铲',
    skillTitle: '极寒护盾',
    skillDesc: '9 颗充盾 · 14s 护盾 · +28px 磁吸',
    cost: 550,
    requiredStoryLevel: 6,
    primary: '#66d9ff',
    secondary: '#e0f7ff',
    bodyFill: '#091b2e',
    visor: '#ffffff',
    trailStyle: 'dual',
    perks: {
      orbMagnetRadius: 28,
      comboWindow: PHYSICS.COMBO_WINDOW,
      nearMissBonus: PHYSICS.NEAR_MISS_BONUS,
      shieldChargeCost: 9,
      shieldDuration: 14,
      startShieldDuration: 0,
      orbScoreMultiplier: 1,
    },
  },
  {
    id: 'solar',
    tier: 3,
    rarity: '史诗',
    name: '烈阳脉冲',
    code: 'SOLARIS',
    tag: '双日冕环跳 · 熔金尾浪滑铲',
    skillTitle: '烈阳过载',
    skillDesc: '8 颗充盾 · 16s 护盾 · 光粒 ×1.15',
    cost: 900,
    requiredStoryLevel: 8,
    primary: '#ffaa2b',
    secondary: '#ff4757',
    bodyFill: '#261206',
    visor: '#fff7d6',
    trailStyle: 'solar',
    perks: {
      orbMagnetRadius: 0,
      comboWindow: PHYSICS.COMBO_WINDOW,
      nearMissBonus: PHYSICS.NEAR_MISS_BONUS,
      shieldChargeCost: 8,
      shieldDuration: 16,
      startShieldDuration: 0,
      orbScoreMultiplier: 1.15,
    },
  },
  {
    id: 'ghost',
    tier: 4,
    rarity: '传说',
    name: '幽灵协议',
    code: 'PHANTOM',
    tag: '三环相位跳 · 全息光盾滑铲',
    skillTitle: '幽灵全能',
    skillDesc: '开局 8s 盾 · 44px 磁吸 · 光粒 ×1.25',
    cost: 1400,
    requiredStoryLevel: 10,
    primary: '#c88cff',
    secondary: '#7df9ff',
    bodyFill: 'rgba(26, 14, 46, 0.42)',
    visor: '#7df9ff',
    trailStyle: 'holo',
    perks: {
      orbMagnetRadius: 44,
      comboWindow: 3.4,
      nearMissBonus: 45,
      shieldChargeCost: 9,
      shieldDuration: 15,
      startShieldDuration: 8,
      orbScoreMultiplier: 1.25,
    },
  },
  {
    id: 'apex',
    tier: 5,
    rarity: '神话',
    name: '虹光天启',
    code: 'APEX-Ω',
    tag: '四环超新星跳 · 虹焰星屑滑铲',
    skillTitle: '终极天启',
    skillDesc: '开局 12s 盾 · 58px 磁吸 · 7 颗充 18s 盾 · 光粒 ×1.5',
    cost: 2400,
    requiredStoryLevel: 12,
    primary: '#ff66e5',
    secondary: '#ffe95c',
    bodyFill: '#1a0a2e',
    visor: '#7df9ff',
    trailStyle: 'apex',
    perks: {
      orbMagnetRadius: 58,
      comboWindow: 4.2,
      nearMissBonus: 90,
      shieldChargeCost: 7,
      shieldDuration: 18,
      startShieldDuration: 12,
      orbScoreMultiplier: 1.5,
    },
  },
] as const;

const SKIN_MAP = new Map<SkinId, SkinDef>(SKINS.map((s) => [s.id, s]));

export function isValidSkinId(value: unknown): value is SkinId {
  return typeof value === 'string' && SKIN_MAP.has(value as SkinId);
}

export function getSkinById(id: SkinId): SkinDef {
  return SKIN_MAP.get(id) ?? SKINS[0];
}

export function resolveSkinColors(
  skin: SkinDef,
  theme: ThemePalette,
): { primary: string; secondary: string; bodyFill: string; visor: string } {
  return {
    primary: skin.primary ?? theme.player,
    secondary: skin.secondary ?? theme.secondary,
    bodyFill: skin.bodyFill,
    visor: skin.visor,
  };
}
