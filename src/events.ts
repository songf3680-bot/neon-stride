export type SurpriseEventKind = 'orb_rush' | 'overdrive' | 'aegis_surge' | 'combo_frenzy';

export interface SurpriseEventDef {
  kind: SurpriseEventKind;
  name: string;
  code: string;
  description: string;
  color: string;
  duration: number;
}

export const SURPRISE_EVENT_FIRST_DELAY = 8;
export const SURPRISE_EVENT_MIN_INTERVAL = 10;
export const SURPRISE_EVENT_MAX_INTERVAL = 15;
export const SURPRISE_EVENT_BANNER_TIME = 1.8;

export const SURPRISE_EVENTS: readonly SurpriseEventDef[] = [
  {
    kind: 'orb_rush',
    name: '光粒狂潮',
    code: 'ORB RUSH',
    description: '光粒额外 +1 能量，光粒得分 ×2',
    color: '#ffe64d',
    duration: 7,
  },
  {
    kind: 'overdrive',
    name: '超频疾驰',
    code: 'OVERDRIVE',
    description: '里程得分 ×2',
    color: '#00f0ff',
    duration: 6,
  },
  {
    kind: 'aegis_surge',
    name: '护盾涌流',
    code: 'AEGIS SURGE',
    description: '光粒额外 +1 护盾充能',
    color: '#7df9ff',
    duration: 7,
  },
  {
    kind: 'combo_frenzy',
    name: '连击狂热',
    code: 'COMBO FRENZY',
    description: '光粒额外 +1 连击段数',
    color: '#ff5cd6',
    duration: 6,
  },
];

export function getSurpriseEventDef(kind: SurpriseEventKind): SurpriseEventDef {
  const found = SURPRISE_EVENTS.find((event) => event.kind === kind);
  if (!found) throw new Error(`Unknown surprise event: ${kind}`);
  return found;
}

/** Picks the next random event while guaranteeing it differs from the previous one. */
export function pickSurpriseEventKind(
  rng: () => number = Math.random,
  lastKind: SurpriseEventKind | null = null,
): SurpriseEventKind {
  const pool = SURPRISE_EVENTS.filter((event) => event.kind !== lastKind);
  const index = Math.min(pool.length - 1, Math.max(0, Math.floor(rng() * pool.length)));
  return pool[index].kind;
}
