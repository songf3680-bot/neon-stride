import type { SkinId, ThemePalette } from './types.ts';

export type SkinTrailStyle = 'prism' | 'spark' | 'dual' | 'solar' | 'holo';

export interface SkinDef {
  id: SkinId;
  name: string;
  code: string;
  tag: string;
  cost: number;
  /** Primary outline/glow color; null means follow active difficulty theme color. */
  primary: string | null;
  secondary: string | null;
  bodyFill: string;
  visor: string;
  trailStyle: SkinTrailStyle;
}

export const SKINS: readonly SkinDef[] = [
  {
    id: 'default',
    name: '棱镜原型',
    code: 'PRISM-01',
    tag: '随色区自适应霓虹',
    cost: 0,
    primary: null,
    secondary: null,
    bodyFill: '#071c2b',
    visor: '#ffffff',
    trailStyle: 'prism',
  },
  {
    id: 'volt',
    name: '电弧突击',
    code: 'VOLT-X',
    tag: '高频电弧火花尾迹',
    cost: 40,
    primary: '#38f9ff',
    secondary: '#93ffea',
    bodyFill: '#061a2c',
    visor: '#e6ffff',
    trailStyle: 'spark',
  },
  {
    id: 'crimson',
    name: '绯红幻影',
    code: 'CRIMSON',
    tag: '洋红双层错位残影',
    cost: 80,
    primary: '#ff2e97',
    secondary: '#ffe066',
    bodyFill: '#240819',
    visor: '#fff2b3',
    trailStyle: 'dual',
  },
  {
    id: 'solar',
    name: '烈阳脉冲',
    code: 'SOLARIS',
    tag: '熔金日冕光环尾焰',
    cost: 140,
    primary: '#ffaa2b',
    secondary: '#ff4757',
    bodyFill: '#261206',
    visor: '#fff7d6',
    trailStyle: 'solar',
  },
  {
    id: 'ghost',
    name: '幽灵协议',
    code: 'PHANTOM',
    tag: '全息空心线框双翼',
    cost: 220,
    primary: '#c88cff',
    secondary: '#7df9ff',
    bodyFill: 'rgba(26, 14, 46, 0.42)',
    visor: '#7df9ff',
    trailStyle: 'holo',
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
