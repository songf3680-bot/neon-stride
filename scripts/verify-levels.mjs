import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  DIFFICULTIES,
  levelComplexity,
  validateLevelPacks,
  validateLevelRoute,
} from './lib/level-validator.mjs';

const dataDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'data');

function readJson(filePath) {
  return JSON.parse(readFileSync(filePath, 'utf8'));
}

const errors = [];
let schema;
try {
  schema = readJson(path.join(dataDir, 'schema.json'));
} catch (error) {
  errors.push(`schema.json: ${error.message}`);
}

const packs = {};
if (schema) {
  for (const difficulty of DIFFICULTIES) {
    try {
      packs[difficulty] = readJson(path.join(dataDir, `${difficulty}.json`));
    } catch (error) {
      errors.push(`${difficulty}.json: ${error.message}`);
    }
  }
}

if (errors.length === 0) {
  errors.push(...validateLevelPacks(packs, schema));
}

if (errors.length === 0) {
  for (const difficulty of DIFFICULTIES) {
    for (const level of packs[difficulty].levels) {
      for (const error of validateLevelRoute(level)) {
        errors.push(`${difficulty}.json: level ${level.id}: ${error}`);
      }
    }
  }
}

if (errors.length > 0) {
  console.error(`关卡数据校验失败（${errors.length} 项）：`);
  for (const error of errors) console.error(`- ${error}`);
  process.exitCode = 1;
} else {
  let totalLevels = 0;
  let totalChunks = 0;
  for (const difficulty of DIFFICULTIES) {
    const { levels } = packs[difficulty];
    const chunks = levels.reduce((sum, level) => sum + level.chunks.length, 0);
    const averageComplexity = Math.round(
      levels.reduce((sum, level) => sum + levelComplexity(level), 0) / levels.length,
    );
    totalLevels += levels.length;
    totalChunks += chunks;
    console.log(
      `✓ ${difficulty}: ${levels.length} 个关卡 / ${chunks} 个片段 / 平均复杂度 ${averageComplexity}`,
    );
  }
  console.log(
    `✓ 关卡数据校验通过：${totalLevels} 个关卡 / ${totalChunks} 个片段，Schema、固定物理约束与 30/60/120 FPS 无护盾路线全部通过`,
  );
}
