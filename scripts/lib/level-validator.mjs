import { validateChunkReachability, validateChunkSequence } from '../../src/chunks.ts';
import { WORLD } from '../../src/types.ts';
import { validateJsonSchema } from './schema-validator.mjs';

export const DIFFICULTIES = Object.freeze(['easy', 'medium', 'hard']);
export const LEVEL_LIMITS = Object.freeze({
  speed: 360,
  maxJumpDistance: 220,
  maxJumpHeight: 120,
  minSafetyGap: 140,
});
export const ROUTE_FPS = Object.freeze([30, 60, 120]);

const EPSILON = 1e-6;

function isInside(value, min, max) {
  return value >= min - EPSILON && value <= max + EPSILON;
}

function validateEntityIds(entities, label, errors) {
  const seen = new Set();
  for (const entity of entities) {
    if (seen.has(entity.id)) errors.push(`${label}: duplicate entity id ${entity.id}`);
    seen.add(entity.id);
  }
}

/**
 * Checks the fixed QA limits independently of the runtime's own analytical validator:
 * 360 px/s, gap <= 220, step-up <= 120, hazard clearance >= 140, plus data continuity.
 */
export function validateLevelConstraints(level) {
  const errors = [];
  const chunks = level.chunks ?? [];
  if (chunks.length === 0) return ['at least one chunk is required'];

  const allPlatforms = [];
  const allHazards = [];
  const allEntities = [];
  let expectedStartX = 0;

  chunks.forEach((chunk, chunkIndex) => {
    const chunkLabel = `chunks[${chunkIndex}](${chunk.name})`;
    if (Math.abs(chunk.startX - expectedStartX) > EPSILON) {
      errors.push(`${chunkLabel}: startX ${chunk.startX} must equal previous endX ${expectedStartX}`);
    }
    if (chunk.endX <= chunk.startX) {
      errors.push(`${chunkLabel}: endX ${chunk.endX} must be greater than startX ${chunk.startX}`);
    }
    expectedStartX = chunk.endX;

    validateEntityIds(chunk.platforms, `${chunkLabel}.platforms`, errors);
    validateEntityIds(chunk.hazards, `${chunkLabel}.hazards`, errors);
    validateEntityIds(chunk.orbs, `${chunkLabel}.orbs`, errors);

    for (const platform of chunk.platforms) {
      allPlatforms.push(platform);
      allEntities.push(platform);
      if (!isInside(platform.x, chunk.startX, chunk.endX) || !isInside(platform.x + platform.w, chunk.startX, chunk.endX)) {
        errors.push(`${chunkLabel}: platform ${platform.id} lies outside chunk bounds`);
      }
      const expected =
        platform.tier === 0
          ? { y: WORLD.GROUND_Y, h: WORLD.GROUND_THICKNESS, oneWay: false }
          : platform.tier === 1
            ? { y: WORLD.TIER1_Y, h: WORLD.RAIL_THICKNESS, oneWay: true }
            : { y: WORLD.TIER2_Y, h: WORLD.RAIL_THICKNESS, oneWay: true };
      if (platform.y !== expected.y || platform.h !== expected.h || platform.oneWay !== expected.oneWay) {
        errors.push(`${chunkLabel}: platform ${platform.id} geometry does not match tier ${platform.tier}`);
      }
    }

    for (const hazard of chunk.hazards) {
      allHazards.push(hazard);
      allEntities.push(hazard);
      if (!isInside(hazard.x, chunk.startX, chunk.endX) || !isInside(hazard.x + hazard.w, chunk.startX, chunk.endX)) {
        errors.push(`${chunkLabel}: hazard ${hazard.id} lies outside chunk bounds`);
      }
      if (hazard.baseY !== hazard.y) {
        errors.push(`${chunkLabel}: hazard ${hazard.id} baseY ${hazard.baseY} must equal y ${hazard.y}`);
      }
      if (hazard.kind !== 'drone' && hazard.bobAmp !== 0) {
        errors.push(`${chunkLabel}: hazard ${hazard.id} (${hazard.kind}) must have bobAmp 0`);
      }
      if (hazard.kind === 'drone' && hazard.bobAmp <= 0) {
        errors.push(`${chunkLabel}: drone ${hazard.id} must declare a positive bobAmp`);
      }
    }

    for (const orb of chunk.orbs) {
      allEntities.push(orb);
      if (!isInside(orb.x, chunk.startX, chunk.endX)) {
        errors.push(`${chunkLabel}: orb ${orb.id} lies outside chunk bounds`);
      }
    }

    const reach = validateChunkReachability(chunk, level.speed, level.speed);
    if (!reach.ok) errors.push(`${chunkLabel}: ${reach.reason}`);
  });

  validateEntityIds(allEntities, 'level', errors);

  const isBridgedByFloatingPlatform = (previous, current) => {
    const maxDistance = LEVEL_LIMITS.maxJumpDistance + EPSILON;
    const maxHeight = LEVEL_LIMITS.maxJumpHeight + EPSILON;
    return allPlatforms.some((platform) => {
      if (platform.tier === 0) return false;
      const previousEnd = previous.x + previous.w;
      const platformEnd = platform.x + platform.w;
      const staysBetween = platform.x >= previousEnd - EPSILON && platformEnd <= current.x + EPSILON;
      if (!staysBetween) return false;
      const rise = previous.y - platform.y;
      const entrySpan = platform.x - previousEnd;
      const exitSpan = current.x - platformEnd;
      return rise >= -EPSILON && rise <= maxHeight && entrySpan <= maxDistance && exitSpan <= maxDistance;
    });
  };

  const grounds = allPlatforms.filter((platform) => platform.tier === 0).sort((a, b) => a.x - b.x);
  for (let i = 1; i < grounds.length; i++) {
    const previous = grounds[i - 1];
    const current = grounds[i];
    const gap = current.x - (previous.x + previous.w);
    if (gap < -EPSILON) {
      errors.push(`ground platforms ${previous.id} and ${current.id} overlap by ${Math.abs(gap)}px`);
    } else if (
      gap > LEVEL_LIMITS.maxJumpDistance + EPSILON &&
      !isBridgedByFloatingPlatform(previous, current)
    ) {
      errors.push(
        `ground gap ${gap}px between platforms ${previous.id} and ${current.id} exceeds maxJumpDistance ${LEVEL_LIMITS.maxJumpDistance}px and has no valid floating step`,
      );
    }
  }

  for (const platform of allPlatforms.filter((candidate) => candidate.tier > 0)) {
    const hasStepUp = allPlatforms.some((other) => {
      if (other.id === platform.id && other.x === platform.x) return false;
      if (other.x >= platform.x) return false;
      const rise = other.y - platform.y;
      if (rise < -EPSILON || rise > LEVEL_LIMITS.maxJumpHeight + EPSILON) return false;
      const horizontalSpan = platform.x - (other.x + other.w);
      return horizontalSpan <= LEVEL_LIMITS.maxJumpDistance + EPSILON;
    });
    if (!hasStepUp) {
      errors.push(
        `floating platform ${platform.id} (tier ${platform.tier}) has no approach within maxJumpHeight ${LEVEL_LIMITS.maxJumpHeight}px and maxJumpDistance ${LEVEL_LIMITS.maxJumpDistance}px`,
      );
    }
  }

  const orderedHazards = [...allHazards].sort((a, b) => a.x - b.x);
  for (let i = 1; i < orderedHazards.length; i++) {
    const previous = orderedHazards[i - 1];
    const current = orderedHazards[i];
    const clearance = current.x - (previous.x + previous.w);
    if (clearance < LEVEL_LIMITS.minSafetyGap - EPSILON) {
      errors.push(
        `hazard clearance ${clearance}px between hazard ${previous.id} (${previous.kind}) and hazard ${current.id} (${current.kind}) is below minSafetyGap ${LEVEL_LIMITS.minSafetyGap}px`,
      );
    }
  }

  return errors;
}

/** Runs the runtime's exhaustive shield-free route search for the stored slice at 30/60/120 FPS. */
export function validateLevelRoute(level, fpsValues = ROUTE_FPS) {
  const errors = [];
  for (const fps of fpsValues) {
    const report = validateChunkSequence(level.chunks, level.speed, 1 / fps);
    if (!report.ok) {
      errors.push(`physics route failed at ${fps}fps: ${report.reason}`);
    }
  }
  return errors;
}

export function validatePack(pack, schema, expectedDifficulty) {
  const errors = validateJsonSchema(schema, pack).map((error) => `schema ${error}`);
  if (errors.length > 0) return errors;

  if (expectedDifficulty !== undefined && pack.difficulty !== expectedDifficulty) {
    errors.push(`difficulty "${pack.difficulty}" does not match file "${expectedDifficulty}.json"`);
  }
  if (pack.speed !== LEVEL_LIMITS.speed) {
    errors.push(`pack speed ${pack.speed} must equal ${LEVEL_LIMITS.speed}`);
  }
  for (const key of ['maxJumpDistance', 'maxJumpHeight', 'minSafetyGap']) {
    if (pack.physics[key] !== LEVEL_LIMITS[key]) {
      errors.push(`physics.${key} ${pack.physics[key]} must equal ${LEVEL_LIMITS[key]}`);
    }
  }

  const ids = new Map();
  const tags = new Map();
  for (const level of pack.levels) {
    const prefix = `level ${level.id}`;
    if (level.difficulty !== pack.difficulty) {
      errors.push(`${prefix}: difficulty "${level.difficulty}" does not match pack "${pack.difficulty}"`);
    }
    if (level.speed !== pack.speed) {
      errors.push(`${prefix}: speed ${level.speed} does not match pack speed ${pack.speed}`);
    }
    if (!level.id.startsWith(`${pack.difficulty}-`)) {
      errors.push(`${prefix}: id must start with "${pack.difficulty}-"`);
    }
    if (!level.tag.startsWith(`${pack.difficulty}/`)) {
      errors.push(`${prefix}: tag "${level.tag}" must start with "${pack.difficulty}/"`);
    }
    if (ids.has(level.id)) errors.push(`${prefix}: duplicate id (also ${ids.get(level.id)})`);
    ids.set(level.id, prefix);
    if (tags.has(level.tag)) errors.push(`${prefix}: duplicate tag "${level.tag}" (also ${tags.get(level.tag)})`);
    tags.set(level.tag, prefix);

    for (const error of validateLevelConstraints(level)) errors.push(`${prefix}: ${error}`);
  }
  return errors;
}

export function validateLevelPacks(packsByDifficulty, schema) {
  const errors = [];
  const idOwners = new Map();
  const tagOwners = new Map();

  for (const difficulty of DIFFICULTIES) {
    const pack = packsByDifficulty[difficulty];
    if (!pack) {
      errors.push(`missing ${difficulty}.json`);
      continue;
    }
    for (const error of validatePack(pack, schema, difficulty)) {
      errors.push(`${difficulty}.json: ${error}`);
    }
    for (const level of pack.levels ?? []) {
      if (idOwners.has(level.id)) {
        errors.push(`duplicate level id "${level.id}" in ${idOwners.get(level.id)} and ${difficulty}.json`);
      } else {
        idOwners.set(level.id, `${difficulty}.json`);
      }
      if (tagOwners.has(level.tag)) {
        errors.push(`duplicate level tag "${level.tag}" in ${tagOwners.get(level.tag)} and ${difficulty}.json`);
      } else {
        tagOwners.set(level.tag, `${difficulty}.json`);
      }
    }
  }
  return errors;
}

export function levelComplexity(level) {
  let hazards = 0;
  let rails = 0;
  let secondTier = 0;
  for (const chunk of level.chunks) {
    hazards += chunk.hazards.length;
    for (const platform of chunk.platforms) {
      if (platform.oneWay) rails++;
      if (platform.tier === 2) secondTier++;
    }
  }
  return level.chunks.length * 100 + hazards * 12 + rails * 3 + secondTier * 5;
}
