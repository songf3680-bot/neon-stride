import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { ChunkGenerator } from '../src/chunks.ts';
import {
  DIFFICULTIES,
  LEVEL_LIMITS,
  validateLevelConstraints,
} from './lib/level-validator.mjs';

function mulberry32(seed) {
  let state = seed;
  return () => {
    state += 0x6d2b79f5;
    let value = Math.imul(state ^ (state >>> 15), 1 | state);
    value ^= value + Math.imul(value ^ (value >>> 7), 61 | value);
    return ((value ^ (value >>> 14)) >>> 0) / 4294967296;
  };
}

const BLUEPRINTS = {
  easy: {
    label: '青蓝入门 · 基础节奏',
    seedBase: 1100,
    levels: [
      {
        id: 'easy-001',
        tag: 'easy/first-jump',
        title: '初次起跳',
        hint: '提前跳过尖刺，落地后保持节奏。',
        patterns: ['warmup_hurdles'],
      },
      {
        id: 'easy-002',
        tag: 'easy/slide-then-jump',
        title: '贴地滑行',
        hint: '遇到低激光立刻下滑，起身后跨过尖刺。',
        patterns: ['slide_gate_run', 'warmup_hurdles'],
      },
      {
        id: 'easy-003',
        tag: 'easy/first-abyss',
        title: '初遇断崖',
        hint: '在崖边最后一步起跳，越过断崖继续前进。',
        patterns: ['abyss_hop'],
      },
      {
        id: 'easy-004',
        tag: 'easy/steady-rhythm',
        title: '稳定节拍',
        hint: '滑铲与起跳交替出现，稳住每次落地。',
        patterns: ['slide_gate_run', 'abyss_hop'],
      },
      {
        id: 'easy-005',
        tag: 'easy/jump-then-slide',
        title: '先跳后滑',
        hint: '先跨过尖刺，再接低激光，落地后立刻下滑。',
        patterns: ['warmup_hurdles', 'slide_gate_run'],
      },
      {
        id: 'easy-006',
        tag: 'easy/abyss-to-spike',
        title: '越崖接刺',
        hint: '越过断崖后先稳住落地，再跳过前方尖刺。',
        patterns: ['abyss_hop', 'warmup_hurdles'],
      },
      {
        id: 'easy-007',
        tag: 'easy/three-beat',
        title: '三段节奏',
        hint: '滑铲、起跳、越崖连续出现，按节拍处理。',
        patterns: ['slide_gate_run', 'warmup_hurdles', 'abyss_hop'],
      },
      {
        id: 'easy-008',
        tag: 'easy/mixed-basics',
        title: '基础混合',
        hint: '把三道基础关口连起来，注意每次落地后的衔接。',
        patterns: ['warmup_hurdles', 'abyss_hop', 'slide_gate_run'],
      },
    ],
  },
  medium: {
    label: '幻紫进阶 · 立体轨道',
    seedBase: 2200,
    levels: [
      {
        id: 'medium-001',
        tag: 'medium/rail-choice',
        title: '悬轨分流',
        hint: '起跳登上悬轨可避开地面护栏与激光。',
        patterns: ['rail_choice', 'slide_gate_run'],
      },
      {
        id: 'medium-002',
        tag: 'medium/sky-bridge',
        title: '空中栈桥',
        hint: '借助悬轨跨过断崖，落地后再处理尖刺。',
        patterns: ['sky_bridge_over_abyss', 'warmup_hurdles'],
      },
      {
        id: 'medium-003',
        tag: 'medium/double-climb',
        title: '双层攀升',
        hint: '先上一层浮轨，再顺势跳上二层。',
        patterns: ['double_tier_climb', 'abyss_hop'],
      },
      {
        id: 'medium-004',
        tag: 'medium/cross-route',
        title: '交错路线',
        hint: '断崖与悬轨接连出现，提前观察落点。',
        patterns: ['abyss_hop', 'rail_choice'],
      },
      {
        id: 'medium-005',
        tag: 'medium/slide-onto-bridge',
        title: '滑行上桥',
        hint: '先滑过低激光，再起跳登上空中栈桥。',
        patterns: ['slide_gate_run', 'sky_bridge_over_abyss'],
      },
      {
        id: 'medium-006',
        tag: 'medium/rail-gap-hurdle',
        title: '悬轨连跳',
        hint: '沿悬轨越过护栏，落地后越崖并跳过尖刺。',
        patterns: ['rail_choice', 'abyss_hop', 'warmup_hurdles'],
      },
      {
        id: 'medium-007',
        tag: 'medium/tier-drop-slide',
        title: '高台落滑',
        hint: '爬上双层高台，回到地面后立刻处理低激光。',
        patterns: ['double_tier_climb', 'slide_gate_run'],
      },
      {
        id: 'medium-008',
        tag: 'medium/sky-rail-fork',
        title: '空中岔路',
        hint: '先走栈桥跨崖，再选择悬轨或地面路线。',
        patterns: ['sky_bridge_over_abyss', 'rail_choice'],
      },
    ],
  },
  hard: {
    label: '烈焰极限 · 复合连段',
    seedBase: 3300,
    levels: [
      {
        id: 'hard-001',
        tag: 'hard/drone-gates',
        title: '无人机封锁',
        hint: '无人机下方要持续滑铲，通过后再起身。',
        patterns: ['drone_gauntlet', 'slide_gate_run', 'warmup_hurdles'],
      },
      {
        id: 'hard-002',
        tag: 'hard/dive-combo',
        title: '坠轨连段',
        hint: '在悬轨护栏前主动下坠，回地面后接滑铲。',
        patterns: ['drop_dive_combo', 'slide_gate_run', 'abyss_hop'],
      },
      {
        id: 'hard-003',
        tag: 'hard/three-dimensional',
        title: '立体穿插',
        hint: '栈桥、双层轨与悬轨连续切换，别抢跳。',
        patterns: ['sky_bridge_over_abyss', 'double_tier_climb', 'rail_choice'],
      },
      {
        id: 'hard-004',
        tag: 'hard/apex-chain',
        title: '终局连奏',
        hint: '无人机、悬轨下坠与双层攀升依次压上。',
        patterns: ['drone_gauntlet', 'drop_dive_combo', 'double_tier_climb'],
      },
      {
        id: 'hard-005',
        tag: 'hard/four-gate-lockdown',
        title: '四重封锁',
        hint: '低激光、无人机、空中栈桥与尖刺连续衔接，保持滑铲节奏。',
        patterns: [
          'slide_gate_run',
          'drone_gauntlet',
          'sky_bridge_over_abyss',
          'warmup_hurdles',
        ],
      },
      {
        id: 'hard-006',
        tag: 'hard/rail-dive-gap',
        title: '悬轨折返',
        hint: '走上悬轨后从护栏前下坠，越崖并滑过最后的低激光。',
        patterns: ['rail_choice', 'drop_dive_combo', 'abyss_hop', 'slide_gate_run'],
      },
      {
        id: 'hard-007',
        tag: 'hard/climb-and-dive',
        title: '攀升与俯冲',
        hint: '先跳过尖刺，再攀升双层高台，最后处理无人机与下坠连段。',
        patterns: [
          'warmup_hurdles',
          'double_tier_climb',
          'drone_gauntlet',
          'drop_dive_combo',
        ],
      },
      {
        id: 'hard-008',
        tag: 'hard/apex-gauntlet',
        title: '极限全餐',
        hint: '无人机开场，接空中栈桥与滑铲，最后从悬轨俯冲落地。',
        patterns: [
          'drone_gauntlet',
          'sky_bridge_over_abyss',
          'slide_gate_run',
          'drop_dive_combo',
        ],
      },
    ],
  },
};

function reindexLevelEntities(chunks) {
  let nextId = 1;
  for (const chunk of chunks) {
    for (const collection of [chunk.platforms, chunk.hazards, chunk.orbs]) {
      for (const entity of collection) entity.id = nextId++;
    }
  }
}

function buildLevel(blueprint, difficulty, levelIndex, seedBase) {
  const baseSeed = seedBase + levelIndex * 100;
  for (let attempt = 0; attempt < 250; attempt++) {
    const rng = mulberry32(baseSeed + attempt);
    const generator = new ChunkGenerator();
    let cursorX = 0;
    const chunks = blueprint.patterns.map((pattern) => {
      const chunk = generator.buildNamedPattern(
        pattern,
        cursorX,
        LEVEL_LIMITS.speed,
        0,
        rng,
      );
      cursorX = chunk.endX;
      return chunk;
    });
    reindexLevelEntities(chunks);

    const level = {
      id: blueprint.id,
      tag: blueprint.tag,
      title: blueprint.title,
      hint: blueprint.hint,
      difficulty,
      speed: LEVEL_LIMITS.speed,
      chunks,
    };
    if (validateLevelConstraints(level).length === 0) {
      return level;
    }
  }
  throw new Error(`Unable to generate a physically valid blueprint for ${blueprint.id}`);
}

export function buildLevelPacks() {
  const packs = {};
  for (const difficulty of DIFFICULTIES) {
    const blueprintPack = BLUEPRINTS[difficulty];
    packs[difficulty] = {
      schemaVersion: 1,
      difficulty,
      label: blueprintPack.label,
      speed: LEVEL_LIMITS.speed,
      physics: {
        maxJumpDistance: LEVEL_LIMITS.maxJumpDistance,
        maxJumpHeight: LEVEL_LIMITS.maxJumpHeight,
        minSafetyGap: LEVEL_LIMITS.minSafetyGap,
      },
      levels: blueprintPack.levels.map((blueprint, index) =>
        buildLevel(blueprint, difficulty, index, blueprintPack.seedBase),
      ),
    };
  }
  return packs;
}

const invokedPath = process.argv[1] ? path.resolve(process.argv[1]) : '';
if (invokedPath === fileURLToPath(import.meta.url)) {
  const dataDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'data');
  mkdirSync(dataDir, { recursive: true });
  const packs = buildLevelPacks();
  for (const difficulty of DIFFICULTIES) {
    const output = path.join(dataDir, `${difficulty}.json`);
    writeFileSync(output, `${JSON.stringify(packs[difficulty], null, 2)}\n`, 'utf8');
    console.log(`generated ${difficulty}.json (${packs[difficulty].levels.length} levels)`);
  }
}
