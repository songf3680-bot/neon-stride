import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { buildLevelPacks } from '../scripts/generate-levels.mjs';
import {
  DIFFICULTIES,
  levelComplexity,
  validateLevelConstraints,
  validateLevelPacks,
  validateLevelRoute,
  validatePack,
} from '../scripts/lib/level-validator.mjs';

const dataDir = new URL('../data/', import.meta.url);

function readJson(name: string): any {
  return JSON.parse(readFileSync(new URL(name, dataDir), 'utf8'));
}

const schema = readJson('schema.json');
const packs: Record<string, any> = Object.fromEntries(
  DIFFICULTIES.map((difficulty) => [difficulty, readJson(`${difficulty}.json`)]),
);

function clone<T>(value: T): T {
  return structuredClone(value);
}

test('三档关卡包通过 JSON Schema 与固定物理约束', () => {
  assert.deepEqual(validateLevelPacks(packs, schema), []);
  for (const difficulty of DIFFICULTIES) {
    const { levels } = packs[difficulty];
    assert.equal(levels.length, 8, `${difficulty} 档应有 8 个关卡`);
    for (const level of levels) {
      assert.deepEqual(validateLevelConstraints(level), [], level.id);
      assert.equal(level.speed, 360);
      assert.ok(level.chunks.length >= 1 && level.chunks.length <= 4);
    }
  }
});

test('24 关 id、tag、障碍序列全局唯一，并覆盖 8 个关卡模板和 4 类障碍', () => {
  const ids = new Set<string>();
  const tags = new Set<string>();
  const templateNames = new Set<string>();
  const sequences = new Set<string>();
  const hazardKinds = new Set<string>();
  for (const difficulty of DIFFICULTIES) {
    for (const level of packs[difficulty].levels) {
      assert.match(level.id, /^(easy|medium|hard)-[0-9]{3}$/);
      assert.ok(level.id.startsWith(`${difficulty}-`));
      assert.ok(level.tag.startsWith(`${difficulty}/`));
      assert.equal(level.difficulty, difficulty);
      ids.add(level.id);
      tags.add(level.tag);
      sequences.add(level.chunks.map((chunk: any) => chunk.name).join('>'));
      for (const chunk of level.chunks) {
        templateNames.add(chunk.name);
        for (const hazard of chunk.hazards) hazardKinds.add(hazard.kind);
      }
    }
  }
  assert.equal(ids.size, 24);
  assert.equal(tags.size, 24);
  assert.equal(sequences.size, 24);
  assert.deepEqual([...hazardKinds].sort(), ['barrier', 'drone', 'laser_low', 'spike']);
  assert.deepEqual(
    [...templateNames].sort(),
    [
      'abyss_hop',
      'double_tier_climb',
      'drone_gauntlet',
      'drop_dive_combo',
      'rail_choice',
      'sky_bridge_over_abyss',
      'slide_gate_run',
      'warmup_hurdles',
    ],
  );
});

test('难度复杂度逐档递增，且无护盾路线在 30/60/120 FPS 全部通过', () => {
  const averages: number[] = [];
  for (const difficulty of DIFFICULTIES) {
    const { levels } = packs[difficulty];
    const average = levels.reduce(
      (sum: number, level: any) => sum + levelComplexity(level),
      0,
    ) / levels.length;
    averages.push(average);
    for (const level of levels) {
      assert.deepEqual(validateLevelRoute(level), [], `${level.id} 无护盾路线`);
    }
  }
  assert.ok(averages[0] < averages[1], `easy ${averages[0]} 应低于 medium ${averages[1]}`);
  assert.ok(averages[1] < averages[2], `medium ${averages[1]} 应低于 hard ${averages[2]}`);
});

test('生成器结果可复现，与 data/ 下已提交关卡逐字段一致', () => {
  assert.deepEqual(buildLevelPacks(), packs);
});

test('Schema 与固定约束回归：速度或安全参数被改大时必须报错', () => {
  const tooFast = clone(packs.easy);
  tooFast.speed = 365;
  assert.ok(validatePack(tooFast, schema, 'easy').some((error: string) => error.includes('schema')));

  const weakJumpLimit = clone(packs.easy);
  weakJumpLimit.physics.maxJumpDistance = 260;
  assert.ok(validatePack(weakJumpLimit, schema, 'easy').length > 0);

  const wrongDifficulty = clone(packs.easy);
  wrongDifficulty.difficulty = 'medium';
  assert.ok(validatePack(wrongDifficulty, schema, 'easy').length > 0);
});

test('约束回归：障碍净间距小于 140 px 或重复实体 id 会被拒绝', () => {
  const crowded = clone(packs.easy.levels[0]);
  const hazards = crowded.chunks[0].hazards;
  assert.ok(hazards.length >= 2);
  hazards[1].x = hazards[0].x + hazards[0].w + 139;

  const crowdedErrors = validateLevelConstraints(crowded);
  assert.ok(
    crowdedErrors.some((error: string) => error.includes('minSafetyGap 140px')),
    crowdedErrors.join('\n'),
  );

  const duplicated = clone(packs.easy.levels[0]);
  const firstChunk = duplicated.chunks[0];
  firstChunk.orbs[0].id = firstChunk.platforms[0].id;
  const duplicateErrors = validateLevelConstraints(duplicated);
  assert.ok(
    duplicateErrors.some((error: string) => error.includes('duplicate entity id')),
    duplicateErrors.join('\n'),
  );
});

test('约束回归：超过 220 px 且没有悬浮落脚面的地面断崖会被拒绝', () => {
  const unbridged = {
    speed: 360,
    chunks: [
      {
        name: 'unbridged_gap',
        startX: 0,
        endX: 441,
        platforms: [
          { id: 1, x: 0, y: 368, w: 100, h: 72, oneWay: false, tier: 0 },
          { id: 2, x: 321, y: 368, w: 120, h: 72, oneWay: false, tier: 0 },
        ],
        hazards: [],
        orbs: [],
      },
    ],
  };
  const errors = validateLevelConstraints(unbridged);
  assert.ok(
    errors.some((error: string) => error.includes('ground gap 221px') && error.includes('no valid floating step')),
    errors.join('\n'),
  );
});
