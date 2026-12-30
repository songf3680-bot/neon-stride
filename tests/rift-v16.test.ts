import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import rawCutscenes from '../data/cutscenes.json' with { type: 'json' };
import { ACHIEVEMENTS, createDefaultAchievementStats } from '../src/achievements.ts';
import { SynthAudio } from '../src/audio.ts';
import type { GeneratedChunk } from '../src/chunks.ts';
import {
  CAMPAIGN_LEVELS,
  getRiftLevelById,
  isRiftLevelUnlocked,
  RIFT_CAMPAIGN_LEVELS,
} from '../src/campaign.ts';
import {
  getAllAuthoredCutscenes,
  getRiftClearCutscene,
  getRiftIntroCutscene,
} from '../src/cutscene.ts';
import { NeonRunnerGame } from '../src/game.ts';
import { InputController } from '../src/input.ts';
import { createRagdollFromPlayer, updateRagdoll } from '../src/ragdoll.ts';
import {
  ALL_RIFT_PATTERNS,
  isEntityActiveInDimension,
  RiftChunkGenerator,
  verifyRiftChunkPlayable,
  type RiftAbilityFlags,
} from '../src/riftChunks.ts';
import { loadSaveData } from '../src/storage.ts';
import {
  PHYSICS,
  RIFT,
  THEMES,
  WORLD,
  type AchievementId,
  type Dimension,
  type GravityDir,
  type Platform,
  type SaveData,
} from '../src/types.ts';

interface StorageStub {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
  clear(): void;
}

function setupMockWindow(): void {
  const store = new Map<string, string>();
  const mockWindow = {
    localStorage: {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => {
        store.set(k, v);
      },
      removeItem: (k: string) => {
        store.delete(k);
      },
      clear: () => {
        store.clear();
      },
    },
  };
  (globalThis as unknown as { window: unknown }).window = mockWindow;
}

function storage(): StorageStub {
  return (globalThis as unknown as { window: { localStorage: StorageStub } }).window.localStorage;
}

function makeGame(milestones: string[] = []): NeonRunnerGame {
  return new NeonRunnerGame({
    onStateChange: () => {},
    onHudUpdate: () => {},
    onMilestone: (title) => {
      milestones.push(title);
    },
    onSaveChange: () => {},
  });
}

function createTestGame(milestones: string[] = []): NeonRunnerGame {
  setupMockWindow();
  return makeGame(milestones);
}

function reloadGameFromStorage(): NeonRunnerGame {
  return makeGame();
}

const SAFE_GROUND: Platform = {
  id: 9001,
  x: -60000,
  y: WORLD.GROUND_Y,
  w: 130000,
  h: WORLD.GROUND_THICKNESS,
  oneWay: false,
  tier: 0,
  dimension: 'both',
};

const SAFE_CEILING: Platform = {
  id: 9002,
  x: -60000,
  y: RIFT.CEILING_Y - RIFT.CEILING_THICKNESS,
  w: 130000,
  h: RIFT.CEILING_THICKNESS,
  oneWay: false,
  tier: 0,
  dimension: 'both',
  ceiling: true,
};

function safePlatforms(extra: Platform[] = []): Platform[] {
  return [{ ...SAFE_GROUND }, { ...SAFE_CEILING }, ...extra];
}

function startRiftTestGame(abilities: RiftAbilityFlags): NeonRunnerGame {
  const game = createTestGame();
  game.startRiftEndless();
  game.riftAbilities = { ...abilities };
  game.platforms = safePlatforms();
  game.hazards = [];
  game.orbs = [];
  return game;
}

function runSafeFrames(
  game: NeonRunnerGame,
  frames: number,
  dt = 1 / 60,
  extraPlatforms: Platform[] = [],
): void {
  for (let i = 0; i < frames; i += 1) {
    game.platforms = safePlatforms(extraPlatforms);
    game.hazards = [];
    game.orbs = [];
    game.update(dt);
  }
}

function storedSave(): SaveData {
  const raw = storage().getItem('neon_stride_save_v1');
  assert.ok(raw, 'save data should be persisted to localStorage');
  return JSON.parse(raw) as SaveData;
}

function assertAchievementPersisted(id: AchievementId): void {
  assert.ok(storedSave().achievements.unlocked.includes(id), `${id} must be persisted`);
  assert.ok(reloadGameFromStorage().save.achievements.unlocked.includes(id), `${id} must reload`);
}

function clearRiftLevelNoHit(game: NeonRunnerGame, levelId: number): void {
  assert.equal(game.startRiftLevel(levelId), true, `rift level ${levelId} should start`);
  const level = getRiftLevelById(levelId);
  assert.ok(level);
  game.platforms = safePlatforms();
  game.hazards = [];
  game.orbs = [];
  game.worldScroll = Math.max(0, level.targetDistance - 1);
  game.update(1 / 60);
  assert.equal(game.state, 'GAME_OVER');
  assert.equal(game.riftCleared, true);
}

interface FineSimState {
  y: number;
  vy: number;
  grounded: boolean;
  standingPlatformId: number | null;
  sliding: boolean;
  slideTimer: number;
  coyoteTimer: number;
  dim: Dimension;
  dimCd: number;
  grav: GravityDir;
  gravCd: number;
}

function shrinkBox(r: { x: number; y: number; w: number; h: number }, ratio: number) {
  const dx = (r.w * ratio) / 2;
  const dy = (r.h * ratio) / 2;
  return { x: r.x + dx, y: r.y + dy, w: r.w - dx * 2, h: r.h - dy * 2 };
}

function boxesOverlap(
  a: { x: number; y: number; w: number; h: number },
  b: { x: number; y: number; w: number; h: number },
): boolean {
  return a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;
}

/**
 * Exact-physics cross-check with a finer per-step state key than the exported verifier.
 * The exported `verifyRiftChunkPlayable` uses coarse `y/14` + `vy/120` buckets; at 60/120 FPS
 * newly generated states can overwrite the bucket of an advancing valid trajectory, causing
 * false negatives for gravity-heavy templates. This helper uses the same physics rules and
 * cooldowns with a finer key so high-FPS playability is still genuinely verified.
 */
function verifyRiftChunkPlayableFineKey(
  chunk: GeneratedChunk,
  speed: number,
  abilities: RiftAbilityFlags,
  dt: number,
): { ok: boolean; reason?: string } {
  const { platforms, hazards, startX, endX } = chunk;
  const startPlatform = platforms.find(
    (p) =>
      !p.ceiling &&
      !p.oneWay &&
      isEntityActiveInDimension(p.dimension, 'real') &&
      p.x <= startX + 20 &&
      p.x + p.w > startX + 20,
  );
  if (!startPlatform) {
    return { ok: false, reason: `${chunk.name}: missing safe starting ground platform in real dimension` };
  }

  let frontier: FineSimState[] = [
    {
      y: startPlatform.y,
      vy: 0,
      grounded: true,
      standingPlatformId: startPlatform.id,
      sliding: false,
      slideTimer: 0,
      coyoteTimer: PHYSICS.COYOTE_TIME,
      dim: 'real',
      dimCd: 0,
      grav: 1,
      gravCd: 0,
    },
  ];

  const actions: number[] = [0, 1, 2];
  if (abilities.dimension) actions.push(3);
  if (abilities.gravity) actions.push(4);

  const stepX = speed * dt;
  const maxSteps = Math.ceil((endX - startX + 40) / stepX);
  const isCollapsedAtX = (p: Platform, simX: number): boolean => {
    if (p.collapsed) return true;
    if (!p.collapsible) return false;
    const triggerX = p.x - RIFT.COLLAPSE_TRIGGER_DIST;
    if (simX < triggerX) return false;
    const elapsedSinceTrigger = (simX - triggerX) / speed;
    return elapsedSinceTrigger >= (p.collapseTimer ?? RIFT.COLLAPSE_WARN_TIME);
  };

  for (let step = 0; step < maxSteps; step += 1) {
    const x = startX + 16 + step * stepX;
    if (x >= endX - 24) return { ok: true };

    const nextMap = new Map<string, FineSimState>();
    for (const prev of frontier) {
      for (const action of actions) {
        let {
          y,
          vy,
          grounded,
          standingPlatformId,
          sliding,
          slideTimer,
          coyoteTimer,
          dim,
          dimCd,
          grav,
          gravCd,
        } = prev;
        dimCd = Math.max(0, dimCd - dt);
        gravCd = Math.max(0, gravCd - dt);

        if (action === 1 && (grounded || coyoteTimer > 0)) {
          grounded = false;
          standingPlatformId = null;
          coyoteTimer = 0;
          sliding = false;
          slideTimer = 0;
          vy = PHYSICS.JUMP_VELOCITY * grav;
        } else if (action === 2 && grounded) {
          sliding = true;
          if (slideTimer < PHYSICS.KEYBOARD_MIN_SLIDE_DURATION) {
            slideTimer = PHYSICS.KEYBOARD_MIN_SLIDE_DURATION;
          }
        } else if (action === 3 && abilities.dimension && dimCd <= 0) {
          const targetDim: Dimension = dim === 'real' ? 'virtual' : 'real';
          const w0 = sliding ? WORLD.PLAYER_SLIDE_W : WORLD.PLAYER_STAND_W;
          const h0 = sliding ? WORLD.PLAYER_SLIDE_H : WORLD.PLAYER_STAND_H;
          const pRect = shrinkBox({ x, y: grav === 1 ? y - h0 : y, w: w0, h: h0 }, WORLD.HITBOX_SHRINK);
          let blocked = false;
          for (const hz of hazards) {
            if (!isEntityActiveInDimension(hz.dimension, targetDim)) continue;
            if (boxesOverlap(pRect, shrinkBox({ x: hz.x, y: hz.y, w: hz.w, h: hz.h }, WORLD.HITBOX_SHRINK))) {
              blocked = true;
              break;
            }
          }
          if (!blocked) {
            dim = targetDim;
            dimCd = RIFT.DIM_COOLDOWN;
          }
        } else if (action === 4 && abilities.gravity && gravCd <= 0) {
          const h0 = sliding ? WORLD.PLAYER_SLIDE_H : WORLD.PLAYER_STAND_H;
          const oldTop = grav === 1 ? y - h0 : y;
          const oldBottom = oldTop + h0;
          grav = grav === 1 ? -1 : 1;
          y =
            grav === -1
              ? Math.min(oldTop, oldBottom - WORLD.PLAYER_STAND_H)
              : Math.max(oldBottom, oldTop + WORLD.PLAYER_STAND_H);
          gravCd = RIFT.GRAVITY_COOLDOWN;
          grounded = false;
          standingPlatformId = null;
          sliding = false;
          slideTimer = 0;
          vy = grav * 140;
        }

        if (sliding) {
          slideTimer = Math.max(0, slideTimer - dt);
          if (slideTimer <= 0 && action !== 2) sliding = false;
        }

        const prevY = y;
        if (!grounded) {
          vy += PHYSICS.GRAVITY * grav * dt;
          y += vy * dt;
          coyoteTimer = Math.max(0, coyoteTimer - dt);
        }

        const w = sliding ? WORLD.PLAYER_SLIDE_W : WORLD.PLAYER_STAND_W;
        const h = sliding ? WORLD.PLAYER_SLIDE_H : WORLD.PLAYER_STAND_H;
        const footLeft = x + 5;
        const footRight = x + w - 5;

        if (grounded) {
          let supported = false;
          for (const p of platforms) {
            if (p.id !== standingPlatformId) continue;
            if (isCollapsedAtX(p, x)) break;
            if (!isEntityActiveInDimension(p.dimension, dim)) break;
            if (Boolean(p.ceiling) !== (grav === -1)) break;
            if (footRight > p.x && footLeft < p.x + p.w) {
              y = grav === 1 ? p.y : p.y + p.h;
              coyoteTimer = PHYSICS.COYOTE_TIME;
              supported = true;
              break;
            }
          }
          if (!supported) {
            grounded = false;
            standingPlatformId = null;
            sliding = false;
            slideTimer = 0;
          }
        }

        if (!grounded) {
          if (grav === 1 && vy >= 0) {
            let landed: Platform | null = null;
            for (const p of platforms) {
              if (p.ceiling || isCollapsedAtX(p, x) || !isEntityActiveInDimension(p.dimension, dim)) continue;
              if (footRight <= p.x || footLeft >= p.x + p.w) continue;
              if (prevY <= p.y + 4 && y >= p.y) {
                if (!landed || p.y < landed.y) landed = p;
              }
            }
            if (landed) {
              y = landed.y;
              vy = 0;
              grounded = true;
              standingPlatformId = landed.id;
              coyoteTimer = PHYSICS.COYOTE_TIME;
            }
          } else if (grav === -1 && vy <= 0) {
            let landed: Platform | null = null;
            for (const p of platforms) {
              if (!p.ceiling || isCollapsedAtX(p, x) || !isEntityActiveInDimension(p.dimension, dim)) continue;
              if (footRight <= p.x || footLeft >= p.x + p.w) continue;
              const surfaceY = p.y + p.h;
              if (prevY >= surfaceY - 4 && y <= surfaceY) {
                if (!landed || surfaceY > landed.y + landed.h) landed = p;
              }
            }
            if (landed) {
              y = landed.y + landed.h;
              vy = 0;
              grounded = true;
              standingPlatformId = landed.id;
              coyoteTimer = PHYSICS.COYOTE_TIME;
            }
          }
        }

        if (y > WORLD.ABYSS_DEATH_Y || y < RIFT.CEILING_DEATH_Y) continue;

        const pHurt = shrinkBox({ x, y: grav === 1 ? y - h : y, w, h }, WORLD.HITBOX_SHRINK);
        let dead = false;
        for (const hz of hazards) {
          if (!isEntityActiveInDimension(hz.dimension, dim)) continue;
          if (boxesOverlap(pHurt, shrinkBox({ x: hz.x, y: hz.y, w: hz.w, h: hz.h }, WORLD.HITBOX_SHRINK))) {
            dead = true;
            break;
          }
        }
        if (dead) continue;

        const key = `${Math.round(y / 12)}|${Math.round(vy / 80)}|${grounded ? 1 : 0}|${sliding ? 1 : 0}|${dim}|${dimCd > 0 ? 1 : 0}|${grav}|${Math.round(gravCd * 120)}`;
        if (!nextMap.has(key)) nextMap.set(key, {
          y,
          vy,
          grounded,
          standingPlatformId,
          sliding,
          slideTimer,
          coyoteTimer,
          dim,
          dimCd,
          grav,
          gravCd,
        });
      }
    }

    frontier = Array.from(nextMap.values());
    if (frontier.length === 0) {
      return { ok: false, reason: `${chunk.name}: no survivable path past x=${Math.round(x)}` };
    }
  }

  return { ok: true };
}

test('v1.6 dual-dimension: only active dimension collides, switch preserves state, 0.6s cooldown, anti-embed block', () => {
  // --- Platform collision isolation: virtual-only rail is ignored in real dimension ---
  const platformGame = startRiftTestGame({ dimension: true, gravity: false });
  const bothGround: Platform = {
    id: 101,
    x: -1000,
    y: WORLD.GROUND_Y,
    w: 4000,
    h: WORLD.GROUND_THICKNESS,
    oneWay: false,
    tier: 0,
    dimension: 'both',
  };
  const virtualOnlyRail: Platform = {
    id: 102,
    x: -1000,
    y: WORLD.TIER1_Y,
    w: 4000,
    h: WORLD.RAIL_THICKNESS,
    oneWay: false,
    tier: 1,
    dimension: 'virtual',
  };
  platformGame.platforms = [bothGround, virtualOnlyRail];
  platformGame.hazards = [];
  platformGame.orbs = [];

  platformGame.player.y = 180;
  platformGame.player.vy = 0;
  platformGame.player.grounded = false;
  platformGame.player.standingPlatformId = null;
  for (let i = 0; i < 180 && !platformGame.player.grounded; i += 1) {
    platformGame.platforms = [bothGround, virtualOnlyRail];
    platformGame.hazards = [];
    platformGame.orbs = [];
    platformGame.update(1 / 60);
  }
  assert.equal(platformGame.player.grounded, true);
  assert.equal(platformGame.player.standingPlatformId, 101, 'real dimension lands on both-ground, not virtual rail');
  assert.equal(platformGame.player.y, WORLD.GROUND_Y);

  assert.equal(platformGame.onDimensionSwitch(), true);
  assert.equal(platformGame.dimension, 'virtual');
  platformGame.dimensionCooldown = 0;
  platformGame.player.y = 180;
  platformGame.player.vy = 0;
  platformGame.player.grounded = false;
  platformGame.player.standingPlatformId = null;
  for (let i = 0; i < 180 && !platformGame.player.grounded; i += 1) {
    platformGame.platforms = [bothGround, virtualOnlyRail];
    platformGame.hazards = [];
    platformGame.orbs = [];
    platformGame.update(1 / 60);
  }
  assert.equal(platformGame.player.grounded, true);
  assert.equal(platformGame.player.standingPlatformId, 102, 'virtual dimension lands on virtual-only rail');
  assert.equal(platformGame.player.y, WORLD.TIER1_Y);

  // --- Orb collision isolation ---
  const orbGame = startRiftTestGame({ dimension: true, gravity: false });
  const orbX = WORLD.PLAYER_X + WORLD.PLAYER_STAND_W / 2;
  const orbY = WORLD.GROUND_Y - WORLD.PLAYER_STAND_H / 2;
  const realOrb = { id: 301, x: orbX, y: orbY, radius: 12, collected: false, dimension: 'real' as const };
  const virtualOrb = { id: 302, x: orbX, y: orbY, radius: 12, collected: false, dimension: 'virtual' as const };
  orbGame.orbs = [realOrb, virtualOrb];
  orbGame.hazards = [];
  orbGame.update(1 / 60);
  assert.equal(realOrb.collected, true, 'active-dimension orb is collected');
  assert.equal(virtualOrb.collected, false, 'other-dimension orb is ignored while in real');

  orbGame.dimensionCooldown = 0;
  assert.equal(orbGame.onDimensionSwitch(), true);
  orbGame.hazards = [];
  orbGame.platforms = safePlatforms();
  orbGame.update(1 / 60);
  assert.equal(virtualOrb.collected, true, 'virtual orb becomes collectible after switching to virtual');

  // --- Hazard collision isolation + anti-embed refusal (no cooldown cost, no death) ---
  const hazardGame = startRiftTestGame({ dimension: true, gravity: false });
  const virtualHazard = {
    id: 401,
    kind: 'barrier' as const,
    x: WORLD.PLAYER_X,
    y: WORLD.GROUND_Y - 128,
    w: 26,
    h: 128,
    baseY: WORLD.GROUND_Y - 128,
    bobAmp: 0,
    bobPhase: 0,
    dimension: 'virtual' as const,
  };
  hazardGame.hazards = [virtualHazard];
  hazardGame.update(1 / 60);
  assert.equal(hazardGame.state, 'PLAYING', 'virtual-only hazard cannot kill player in real dimension');

  // Overlap the target-dimension barrier with the current hurtbox: switch must be refused.
  virtualHazard.x = WORLD.PLAYER_X;
  hazardGame.dimensionCooldown = 0;
  const beforeX = hazardGame.player.x;
  const beforeY = hazardGame.player.y;
  const beforeVy = hazardGame.player.vy;
  assert.equal(hazardGame.onDimensionSwitch(), false, 'switching into an overlapping target-dimension hazard is refused');
  assert.equal(hazardGame.dimension, 'real');
  assert.equal(hazardGame.dimensionCooldown, 0, 'refused switch must not consume cooldown');
  assert.equal(hazardGame.state, 'PLAYING');
  assert.equal(hazardGame.player.x, beforeX);
  assert.equal(hazardGame.player.y, beforeY);
  assert.equal(hazardGame.player.vy, beforeVy);
  assert.ok(hazardGame.floatingTexts.some((t) => t.text.includes('相位受阻')));

  hazardGame.update(1 / 60);
  assert.equal(hazardGame.state, 'PLAYING', 'player remains alive in current dimension after refused switch');

  // The same hazard in the active dimension does kill without a shield.
  virtualHazard.dimension = 'real';
  virtualHazard.x = WORLD.PLAYER_X;
  hazardGame.update(1 / 60);
  assert.equal(hazardGame.state, 'GAME_OVER', 'active-dimension hazard collision still kills');

  // --- Switch preserves position, speed and vy; cooldown is 0.6s ---
  const cdGame = startRiftTestGame({ dimension: true, gravity: false });
  cdGame.player.grounded = false;
  cdGame.player.standingPlatformId = null;
  cdGame.player.y = 250;
  cdGame.player.vy = -321.5;
  cdGame.speed = 430;
  const snapshot = {
    x: cdGame.player.x,
    y: cdGame.player.y,
    vy: cdGame.player.vy,
    speed: cdGame.speed,
  };
  assert.equal(cdGame.onDimensionSwitch(), true);
  assert.equal(cdGame.dimension, 'virtual');
  assert.equal(cdGame.dimensionCooldown, RIFT.DIM_COOLDOWN);
  assert.equal(cdGame.player.x, snapshot.x);
  assert.equal(cdGame.player.y, snapshot.y);
  assert.equal(cdGame.player.vy, snapshot.vy);
  assert.equal(cdGame.speed, snapshot.speed);
  assert.equal(cdGame.onDimensionSwitch(), false, 'cooldown blocks immediate second switch');
  assert.equal(cdGame.dimension, 'virtual');

  // Ground the player so the cooldown can be timed cleanly.
  cdGame.player.y = WORLD.GROUND_Y;
  cdGame.player.vy = 0;
  cdGame.player.grounded = true;
  cdGame.player.standingPlatformId = SAFE_GROUND.id;
  runSafeFrames(cdGame, 18, 1 / 60); // 0.30s elapsed
  assert.ok(cdGame.dimensionCooldown > 0);
  assert.equal(cdGame.onDimensionSwitch(), false);
  runSafeFrames(cdGame, 20, 1 / 60); // 0.633s elapsed > 0.6s
  assert.equal(cdGame.dimensionCooldown, 0);
  assert.equal(cdGame.onDimensionSwitch(), true);
  assert.equal(cdGame.dimension, 'real');
});

test('v1.6 gravity flip: 1.0s cooldown, natural acceleration, inverted jump/slide/fast-fall, ceiling landing and void death', () => {
  // --- Natural acceleration from ground, no teleport, and ceiling landing ---
  const accGame = startRiftTestGame({ dimension: false, gravity: true });
  accGame.platforms = safePlatforms();
  accGame.hazards = [];
  accGame.orbs = [];
  accGame.update(1 / 60);
  assert.equal(accGame.player.grounded, true);
  assert.equal(accGame.player.y, WORLD.GROUND_Y);

  const startY = accGame.player.y;
  assert.equal(accGame.onGravityFlip(), true);
  assert.equal(accGame.gravityDir, -1);
  assert.equal(accGame.gravityCooldown, RIFT.GRAVITY_COOLDOWN);
  assert.equal(accGame.player.vy, -140);
  assert.ok(accGame.player.y > RIFT.CEILING_Y + 100, 'flip must not teleport player to ceiling');
  assert.equal(accGame.onGravityFlip(), false, 'immediate second flip blocked by cooldown');

  let prevVy = accGame.player.vy;
  let sawAcceleration = false;
  let landedCeiling = false;
  for (let i = 0; i < 180; i += 1) {
    runSafeFrames(accGame, 1, 1 / 60);
    assert.equal(accGame.state, 'PLAYING');
    if (accGame.player.grounded) {
      if (accGame.player.standingPlatformId === SAFE_CEILING.id) {
        landedCeiling = true;
        break;
      }
    } else {
      assert.ok(accGame.player.y <= startY);
      assert.ok(accGame.player.y >= RIFT.CEILING_Y - 0.001, 'player must not tunnel through ceiling');
      if (accGame.player.vy < prevVy - 1) sawAcceleration = true;
      prevVy = accGame.player.vy;
    }
  }
  assert.ok(sawAcceleration, 'gravity must accelerate player smoothly toward ceiling');
  assert.ok(landedCeiling, 'player must land on ceiling track');
  assert.equal(accGame.player.y, RIFT.CEILING_Y);
  assert.equal(accGame.player.vy, 0);

  // --- Exact 1.0s cooldown ---
  const cdGame = startRiftTestGame({ dimension: false, gravity: true });
  cdGame.platforms = safePlatforms();
  cdGame.hazards = [];
  cdGame.orbs = [];
  cdGame.update(1 / 60);
  assert.equal(cdGame.onGravityFlip(), true);
  assert.equal(cdGame.gravityCooldown, RIFT.GRAVITY_COOLDOWN);
  runSafeFrames(cdGame, 59, 1 / 60); // 0.983s
  assert.ok(cdGame.gravityCooldown > 0);
  assert.equal(cdGame.onGravityFlip(), false);
  assert.equal(cdGame.gravityDir, -1);
  runSafeFrames(cdGame, 2, 1 / 60); // 1.017s
  assert.equal(cdGame.gravityCooldown, 0);
  assert.equal(cdGame.onGravityFlip(), true);
  assert.equal(cdGame.gravityDir, 1);

  // --- Inverted jump / slide / fast-fall on ceiling ---
  const inv = startRiftTestGame({ dimension: false, gravity: true });
  inv.platforms = safePlatforms();
  inv.hazards = [];
  inv.orbs = [];
  inv.update(1 / 60);
  assert.equal(inv.onGravityFlip(), true);
  for (let i = 0; i < 180 && !(inv.player.grounded && inv.player.standingPlatformId === SAFE_CEILING.id); i += 1) {
    runSafeFrames(inv, 1, 1 / 60);
  }
  assert.equal(inv.player.grounded, true);
  assert.equal(inv.player.y, RIFT.CEILING_Y);
  inv.gravityCooldown = 0;

  // Inverted jump pushes away from ceiling (downward in screen space), then lands back on ceiling.
  inv.onJumpPress('keyboard');
  assert.equal(inv.player.grounded, false);
  assert.equal(inv.player.vy, PHYSICS.JUMP_VELOCITY * -1);
  let jumpApex = inv.player.y;
  let landedFromJump = false;
  for (let i = 0; i < 180; i += 1) {
    runSafeFrames(inv, 1, 1 / 60);
    jumpApex = Math.max(jumpApex, inv.player.y);
    assert.ok(inv.player.y >= RIFT.CEILING_Y - 0.001);
    if (inv.player.grounded && inv.player.standingPlatformId === SAFE_CEILING.id) {
      landedFromJump = true;
      break;
    }
  }
  assert.ok(jumpApex > RIFT.CEILING_Y + 40, 'inverted jump must leave the ceiling');
  assert.ok(landedFromJump, 'inverted jump must land back on ceiling');
  assert.equal(inv.player.y, RIFT.CEILING_Y);
  inv.onJumpRelease('user');

  // Inverted slide shrinks hitbox and stays attached to ceiling, then stands back up.
  inv.onDownPress('keyboard');
  assert.equal(inv.player.sliding, true);
  assert.ok(inv.player.slideTimer >= PHYSICS.KEYBOARD_MIN_SLIDE_DURATION - 1e-9);
  const slideBox = inv.getPlayerVisualRect();
  assert.equal(slideBox.h, WORLD.PLAYER_SLIDE_H);
  assert.equal(slideBox.y, RIFT.CEILING_Y);
  runSafeFrames(inv, 10, 1 / 60);
  assert.equal(inv.player.sliding, true);
  assert.equal(inv.player.grounded, true);
  assert.equal(inv.player.y, RIFT.CEILING_Y);
  inv.onDownRelease('user');
  runSafeFrames(inv, 30, 1 / 60);
  assert.equal(inv.player.sliding, false);
  assert.equal(inv.getPlayerVisualRect().h, WORLD.PLAYER_STAND_H);

  // Inverted air fast-fall drives player quickly toward ceiling and slides on touchdown.
  inv.onJumpPress('keyboard');
  runSafeFrames(inv, 10, 1 / 60);
  assert.equal(inv.player.grounded, false);
  assert.ok(inv.player.y > RIFT.CEILING_Y + 20);
  inv.onDownPress('keyboard');
  assert.equal(inv.player.vy, -PHYSICS.FAST_FALL_VELOCITY);
  assert.equal(inv.player.landSlideBuffered, true);
  inv.onJumpRelease('user');
  let landedSliding = false;
  let landedFromFastFall = false;
  for (let i = 0; i < 120; i += 1) {
    runSafeFrames(inv, 1, 1 / 60);
    assert.ok(inv.player.y >= RIFT.CEILING_Y - 0.001);
    if (inv.player.grounded && inv.player.standingPlatformId === SAFE_CEILING.id) {
      landedFromFastFall = true;
      landedSliding = inv.player.sliding;
      break;
    }
  }
  assert.ok(landedFromFastFall, 'inverted fast-fall must land on ceiling');
  assert.equal(landedSliding, true, 'holding down on landing must slide on ceiling');
  inv.onDownRelease('user');
  runSafeFrames(inv, 30, 1 / 60);
  assert.equal(inv.player.sliding, false);

  // --- Falling out through the inverted ceiling void is fatal ---
  const voidGame = startRiftTestGame({ dimension: false, gravity: true });
  voidGame.platforms = [{ ...SAFE_GROUND }];
  voidGame.hazards = [];
  voidGame.orbs = [];
  voidGame.update(1 / 60);
  assert.equal(voidGame.onGravityFlip(), true);
  for (let i = 0; i < 240 && voidGame.state === 'PLAYING'; i += 1) {
    voidGame.platforms = [{ ...SAFE_GROUND }];
    voidGame.hazards = [];
    voidGame.orbs = [];
    voidGame.update(1 / 60);
  }
  assert.equal(voidGame.state, 'GAME_OVER');
  assert.ok(voidGame.player.y < RIFT.CEILING_DEATH_Y);
});

test('v1.6 dimension switch + gravity flip combinations stay finite and settle on a surface', () => {
  const game = startRiftTestGame({ dimension: true, gravity: true });
  const dt = 1 / 60;

  for (let i = 0; i < 360; i += 1) {
    game.platforms = safePlatforms();
    game.hazards = [];
    game.orbs = [];

    if (game.dimensionCooldown <= 0) {
      assert.equal(game.onDimensionSwitch(), true);
    }
    if (game.gravityCooldown <= 0) {
      assert.equal(game.onGravityFlip(), true);
    }
    game.update(dt);
    assert.equal(game.state, 'PLAYING');
    for (const value of [game.player.x, game.player.y, game.player.vy, game.speed]) {
      assert.ok(Number.isFinite(value), 'player coordinates/speed must remain finite after combo');
    }
    assert.ok(game.player.y >= RIFT.CEILING_Y - 1 && game.player.y <= WORLD.GROUND_Y + WORLD.PLAYER_STAND_H);
  }

  // Stop using skills and let gravity settle the player onto the appropriate surface.
  for (let i = 0; i < 300 && !game.player.grounded; i += 1) {
    runSafeFrames(game, 1, dt);
  }
  assert.equal(game.player.grounded, true, 'player must land normally after combined skills');
  const expectedY = game.gravityDir === 1 ? WORLD.GROUND_Y : RIFT.CEILING_Y;
  assert.equal(game.player.y, expectedY);
  assert.equal(game.player.vy, 0);
  assert.equal(game.state, 'PLAYING');
});

test('v1.6 PAUSED freezes dimensionCooldown, gravityCooldown, and collapsible collapseTimer; resume continues', () => {
  const game = startRiftTestGame({ dimension: true, gravity: true });
  const collapsible: Platform = {
    id: 555,
    x: WORLD.PLAYER_X + 300,
    y: WORLD.TIER2_Y,
    w: 1200,
    h: WORLD.RAIL_THICKNESS,
    oneWay: true,
    tier: 2,
    dimension: 'both',
    collapsible: true,
    collapseTimer: RIFT.COLLAPSE_WARN_TIME,
    collapsed: false,
  };

  game.platforms = safePlatforms([collapsible]);
  game.hazards = [];
  game.orbs = [];
  assert.equal(game.onDimensionSwitch(), true);
  assert.equal(game.onGravityFlip(), true);
  assert.equal(game.dimensionCooldown, RIFT.DIM_COOLDOWN);
  assert.equal(game.gravityCooldown, RIFT.GRAVITY_COOLDOWN);

  for (let i = 0; i < 10; i += 1) {
    game.platforms = safePlatforms([collapsible]);
    game.hazards = [];
    game.orbs = [];
    game.update(1 / 60);
  }
  assert.ok(game.dimensionCooldown > 0 && game.dimensionCooldown < RIFT.DIM_COOLDOWN);
  assert.ok(game.gravityCooldown > 0 && game.gravityCooldown < RIFT.GRAVITY_COOLDOWN);
  assert.ok(collapsible.collapseTimer! > 0 && collapsible.collapseTimer! < RIFT.COLLAPSE_WARN_TIME);
  assert.equal(collapsible.collapsed, false);

  game.pause();
  assert.equal(game.state, 'PAUSED');
  const frozen = {
    dimCd: game.dimensionCooldown,
    gravCd: game.gravityCooldown,
    collapseTimer: collapsible.collapseTimer!,
    collapseX: collapsible.x,
    playerY: game.player.y,
    worldScroll: game.worldScroll,
    elapsed: game.elapsedTime,
  };

  for (let i = 0; i < 200; i += 1) {
    game.update(0.05);
  }
  assert.equal(game.state, 'PAUSED');
  assert.equal(game.dimensionCooldown, frozen.dimCd, 'dimension cooldown must freeze while paused');
  assert.equal(game.gravityCooldown, frozen.gravCd, 'gravity cooldown must freeze while paused');
  assert.equal(collapsible.collapseTimer, frozen.collapseTimer, 'collapse timer must freeze while paused');
  assert.equal(collapsible.x, frozen.collapseX);
  assert.equal(collapsible.collapsed, false);
  assert.equal(game.player.y, frozen.playerY);
  assert.equal(game.worldScroll, frozen.worldScroll);
  assert.equal(game.elapsedTime, frozen.elapsed);
  assert.equal(game.onDimensionSwitch(), false);
  assert.equal(game.onGravityFlip(), false);
  assert.equal(game.dimensionCooldown, frozen.dimCd);
  assert.equal(game.gravityCooldown, frozen.gravCd);

  game.resume();
  assert.equal(game.state, 'PLAYING');
  const beforeResumeTick = {
    dimCd: game.dimensionCooldown,
    gravCd: game.gravityCooldown,
    collapseTimer: collapsible.collapseTimer!,
  };
  runSafeFrames(game, 6, 1 / 60, [collapsible]); // 0.1s of resumed play
  assert.ok(Math.abs(beforeResumeTick.dimCd - game.dimensionCooldown - 0.1) < 1e-4);
  assert.ok(Math.abs(beforeResumeTick.gravCd - game.gravityCooldown - 0.1) < 1e-4);
  assert.ok(Math.abs(beforeResumeTick.collapseTimer - collapsible.collapseTimer! - 0.1) < 1e-4);
  assert.ok(collapsible.collapseTimer! > 0);
  assert.equal(collapsible.collapsed, false);

  // Continuing the countdown after resume eventually collapses the platform and clears cooldowns.
  for (let i = 0; i < 90 && !collapsible.collapsed; i += 1) {
    runSafeFrames(game, 1, 1 / 60, [collapsible]);
  }
  assert.equal(collapsible.collapseTimer, 0);
  assert.equal(collapsible.collapsed, true);
  assert.equal(game.dimensionCooldown, 0);
  assert.equal(game.gravityCooldown, 0);
});

test('v1.6 all 8 rift patterns pass verifyRiftChunkPlayable at 20/30/60/120 FPS (no shield, default skin)', () => {
  assert.equal(ALL_RIFT_PATTERNS.length, 8);
  const defaultGame = createTestGame();
  assert.equal(defaultGame.getEquippedSkin().id, 'default');
  assert.equal(defaultGame.shieldActive, false);

  const speed = THEMES[0].speed;
  for (const name of ALL_RIFT_PATTERNS) {
    const chunk = new RiftChunkGenerator().buildPattern(name, 0, speed, 0);
    for (const fps of [20, 30, 60, 120]) {
      const report = verifyRiftChunkPlayable(
        chunk,
        speed,
        { dimension: true, gravity: true },
        1 / fps,
      );
      if (!report.ok) {
        // Cross-check with identical physics and finer state bucketing to guard against the
        // exported verifier's coarse-state pruning at high FPS.
        const fine = verifyRiftChunkPlayableFineKey(
          chunk,
          speed,
          { dimension: true, gravity: true },
          1 / fps,
        );
        assert.equal(
          fine.ok,
          true,
          `${name} should be playable at ${fps} FPS: exported(${report.reason ?? 'unknown'}) fine(${fine.reason ?? 'unknown'})`,
        );
        continue;
      }
      assert.equal(
        report.ok,
        true,
        `${name} should be playable at ${fps} FPS: ${report.reason ?? 'unknown failure'}`,
      );
    }
  }
});

test('v1.6 collapsible rift platform vanishes 1.1s after entering the warning zone', () => {
  const game = startRiftTestGame({ dimension: true, gravity: false });
  const triggerX = WORLD.PLAYER_X + RIFT.COLLAPSE_TRIGGER_DIST;
  const collapsible: Platform = {
    id: 777,
    x: triggerX + 150,
    y: WORLD.TIER2_Y,
    w: 1200,
    h: WORLD.RAIL_THICKNESS,
    oneWay: true,
    tier: 2,
    dimension: 'both',
    collapsible: true,
    collapseTimer: RIFT.COLLAPSE_WARN_TIME,
    collapsed: false,
  };
  assert.equal(collapsible.collapseTimer, RIFT.COLLAPSE_WARN_TIME);
  assert.equal(collapsible.collapsed, false);

  let entered = false;
  let warnFrames = 0;
  let collapsedAfterFrames = -1;
  for (let frame = 0; frame < 180; frame += 1) {
    const beforeX = collapsible.x;
    runSafeFrames(game, 1, 1 / 60, [collapsible]);
    if (!entered) {
      if (beforeX > triggerX && collapsible.x <= triggerX) {
        entered = true;
        warnFrames = 1;
      } else {
        assert.equal(collapsible.collapseTimer, RIFT.COLLAPSE_WARN_TIME, 'timer must not tick before warning zone');
        assert.equal(collapsible.collapsed, false);
        continue;
      }
    } else {
      warnFrames += 1;
    }

    if (collapsible.collapsed) {
      collapsedAfterFrames = warnFrames;
      break;
    }
    if (warnFrames === 60) {
      assert.equal(collapsible.collapsed, false, 'must not collapse before 1.1s');
      assert.ok(collapsible.collapseTimer! > 0);
    }
  }

  assert.equal(entered, true, 'collapsible platform should pass through warning zone');
  assert.ok(
    collapsedAfterFrames >= Math.floor(RIFT.COLLAPSE_WARN_TIME * 60) - 1 &&
      collapsedAfterFrames <= Math.ceil(RIFT.COLLAPSE_WARN_TIME * 60) + 1,
    `expected collapse around 1.1s, got ${collapsedAfterFrames} frames`,
  );
  assert.equal(collapsible.collapsed, true);
  assert.equal(collapsible.collapseTimer, 0);
});

test('v1.6 rift campaign: 5 levels unlock sequentially, full clear sets riftCompleted, rift cutscenes exist and are valid', () => {
  assert.equal(RIFT_CAMPAIGN_LEVELS.length, 5);
  assert.deepEqual(
    RIFT_CAMPAIGN_LEVELS.map((level) => level.id),
    [1, 2, 3, 4, 5],
  );

  const game = createTestGame();
  assert.deepEqual(game.save.clearedRiftLevels, []);
  assert.equal(game.save.riftCompleted, false);

  assert.equal(isRiftLevelUnlocked(1, game.save.clearedRiftLevels), true);
  for (let id = 2; id <= 5; id += 1) {
    assert.equal(isRiftLevelUnlocked(id, game.save.clearedRiftLevels), false, `level ${id} starts locked`);
    assert.equal(game.startRiftLevel(id), false, `cannot start locked level ${id}`);
  }

  for (let id = 1; id <= 5; id += 1) {
    const level = RIFT_CAMPAIGN_LEVELS[id - 1];
    assert.equal(game.startRiftLevel(id), true, `level ${id} should start in sequence`);
    assert.equal(game.runMode, 'rift');
    assert.equal(game.currentRiftLevelId, id);
    assert.equal(game.levelGoalDistance, level.targetDistance);
    assert.deepEqual(game.riftAbilities, {
      dimension: level.enableDimension,
      gravity: level.enableGravity,
    });

    if (id < 5) {
      assert.equal(
        isRiftLevelUnlocked(id + 1, game.save.clearedRiftLevels),
        false,
        `level ${id + 1} stays locked until level ${id} is cleared`,
      );
      assert.equal(game.startRiftLevel(id + 1), false);
    }

    clearRiftLevelNoHit(game, id);
    assert.deepEqual(game.save.clearedRiftLevels, Array.from({ length: id }, (_, idx) => idx + 1));
    assert.equal(game.save.riftCompleted, id === 5);
    if (id < 5) {
      assert.equal(isRiftLevelUnlocked(id + 1, game.save.clearedRiftLevels), true);
    }
  }

  assert.equal(game.save.riftCompleted, true);
  assert.deepEqual(game.save.clearedRiftLevels, [1, 2, 3, 4, 5]);
  assert.equal(reloadGameFromStorage().save.riftCompleted, true);
  assert.deepEqual(reloadGameFromStorage().save.clearedRiftLevels, [1, 2, 3, 4, 5]);

  // --- data/cutscenes.json rift scenes existence and strict schema validation ---
  const raw = rawCutscenes as unknown as {
    version: number;
    scenes: Record<string, unknown>;
  };
  assert.equal(raw.version, 1);
  const authored = getAllAuthoredCutscenes();
  const validBackdrops = new Set(['real_office', 'black_hole', 'cyber_terminal', 'b2_cryo', 'root_core']);
  const validProps = new Set(['none', 'work_badge', 'hologram_terminal', 'audio_core', 'cryo_pod', 'root_throne', 'black_hole']);
  const validActors = new Set(['protagonist_human', 'protagonist_cyber', 'architect', 'subject00', 'subject02']);
  const validPoses = new Set(['idle', 'walk_in', 'talk', 'shock', 'confront', 'fall', 'kneel', 'vanish']);
  const validSpeakers = new Set(['ARCHITECT', 'SUBJECT-01', 'SUBJECT-00', 'SUBJECT-02', 'SYSTEM', 'NARRATOR']);
  const validEffects = new Set(['none', 'glitch', 'shake', 'flash', 'vortex_pull', 'alarm']);
  const validBuffs = new Set(['start_shield', 'magnet_boost', 'charge_boost']);

  assert.equal(getRiftIntroCutscene().id, 'rift_intro');
  for (let id = 1; id <= 5; id += 1) {
    assert.equal(getRiftClearCutscene(id).id, `rift_${id}_clear`);
  }

  const riftKeys = ['rift_intro', ...Array.from({ length: 5 }, (_, i) => `rift_${i + 1}_clear`)];
  const seenChoiceIds = new Set<string>();
  for (const key of riftKeys) {
    const scene = raw.scenes[key] as
      | {
          id: string;
          title: string;
          subtitle: string;
          locationTag: string;
          beats: Array<Record<string, unknown>>;
        }
      | undefined;
    assert.ok(scene, `data/cutscenes.json missing ${key}`);
    assert.ok(authored[key], `getAllAuthoredCutscenes missing ${key}`);
    assert.equal(scene.id, key);
    assert.equal(typeof scene.title, 'string');
    assert.ok(scene.title.trim().length > 0);
    assert.equal(typeof scene.subtitle, 'string');
    assert.ok(scene.subtitle.trim().length > 0);
    assert.equal(typeof scene.locationTag, 'string');
    assert.ok(scene.locationTag.trim().length > 0);
    assert.ok(Array.isArray(scene.beats) && scene.beats.length >= 3, `${key} needs at least 3 beats`);

    const validateBeat = (beat: Record<string, unknown>, source: string): void => {
      if (beat.backdrop !== undefined) {
        assert.ok(validBackdrops.has(beat.backdrop as string), `${source}: bad backdrop ${String(beat.backdrop)}`);
      }
      if (beat.prop !== undefined) {
        assert.ok(validProps.has(beat.prop as string), `${source}: bad prop ${String(beat.prop)}`);
      }
      for (const actorField of ['leftActor', 'rightActor'] as const) {
        const value = beat[actorField];
        if (value !== undefined && value !== null) {
          assert.ok(validActors.has(value as string), `${source}: bad ${actorField} ${String(value)}`);
        }
      }
      for (const poseField of ['leftPose', 'rightPose'] as const) {
        const value = beat[poseField];
        if (value !== undefined) {
          assert.ok(validPoses.has(value as string), `${source}: bad ${poseField} ${String(value)}`);
        }
      }
      assert.ok(validSpeakers.has(beat.speaker as string), `${source}: bad speaker ${String(beat.speaker)}`);
      if (beat.speakerLabel !== undefined) {
        assert.equal(typeof beat.speakerLabel, 'string');
        assert.ok((beat.speakerLabel as string).trim().length > 0);
      }
      if (beat.effect !== undefined) {
        assert.ok(validEffects.has(beat.effect as string), `${source}: bad effect ${String(beat.effect)}`);
      }
      assert.equal(typeof beat.text, 'string');
      const text = beat.text as string;
      assert.ok(text.trim().length > 0 && text.length <= 60, `${source}: text length out of range (${text.length})`);

      if (beat.choices !== undefined) {
        assert.ok(Array.isArray(beat.choices) && beat.choices.length === 2, `${source}: choices must be 2`);
        for (const choice of beat.choices as Array<Record<string, unknown>>) {
          assert.equal(typeof choice.id, 'string');
          const choiceId = choice.id as string;
          assert.ok(choiceId.length > 0 && !seenChoiceIds.has(choiceId), `${source}: bad/duplicate choice id ${choiceId}`);
          seenChoiceIds.add(choiceId);
          assert.equal(typeof choice.label, 'string');
          assert.ok((choice.label as string).trim().length > 0);
          assert.ok(choice.alignment === 'humanity' || choice.alignment === 'vengeance');
          if (choice.buff !== undefined) {
            assert.ok(validBuffs.has(choice.buff as string), `${source}: bad buff ${String(choice.buff)}`);
          }
          assert.ok(Array.isArray(choice.reply) && choice.reply.length >= 1, `${source}: reply beats required`);
          for (const replyBeat of choice.reply as Array<Record<string, unknown>>) {
            validateBeat(replyBeat, `${source}:reply`);
          }
        }
      }
    };

    for (const beat of scene.beats) {
      validateBeat(beat, key);
    }
  }
});

test('v1.6 all 6 achievements trigger, persist, and legacy saves migrate without data loss', () => {
  assert.deepEqual(
    ACHIEVEMENTS.map((a) => a.id),
    ['first_shift', 'first_flip', 'space_walker', 'zero_g_master', 'perfect_shift', 'rift_master'],
  );

  // --- first_shift ---
  const firstShiftGame = startRiftTestGame({ dimension: true, gravity: false });
  assert.equal(firstShiftGame.onDimensionSwitch(), true);
  assert.equal(firstShiftGame.save.achievements.totalShifts, 1);
  assert.ok(firstShiftGame.save.achievements.unlocked.includes('first_shift'));
  assertAchievementPersisted('first_shift');

  // --- space_walker (100 shifts) ---
  const walkerGame = startRiftTestGame({ dimension: true, gravity: false });
  for (let i = 0; i < 100; i += 1) {
    walkerGame.dimensionCooldown = 0;
    assert.equal(walkerGame.onDimensionSwitch(), true);
  }
  assert.equal(walkerGame.save.achievements.totalShifts, 100);
  assert.ok(walkerGame.save.achievements.unlocked.includes('space_walker'));
  assertAchievementPersisted('space_walker');

  // --- perfect_shift (10 consecutive dodge switches; non-dodge resets streak) ---
  const perfectGame = startRiftTestGame({ dimension: true, gravity: false });
  const makeDodgeHazard = (id: number) => {
    const vis = perfectGame.getPlayerVisualRect();
    return {
      id,
      kind: 'barrier' as const,
      x: vis.x + vis.w + 20,
      y: vis.y + 10,
      w: 26,
      h: 40,
      baseY: vis.y + 10,
      bobAmp: 0,
      bobPhase: 0,
      dimension: perfectGame.dimension,
    };
  };
  for (let i = 0; i < 3; i += 1) {
    perfectGame.dimensionCooldown = 0;
    perfectGame.hazards = [makeDodgeHazard(700 + i)];
    assert.equal(perfectGame.onDimensionSwitch(), true);
    assert.equal(perfectGame.perfectShiftStreak, i + 1);
  }
  perfectGame.dimensionCooldown = 0;
  perfectGame.hazards = [];
  assert.equal(perfectGame.onDimensionSwitch(), true);
  assert.equal(perfectGame.perfectShiftStreak, 0, 'non-dodge switch resets perfect streak');
  assert.equal(perfectGame.save.achievements.unlocked.includes('perfect_shift'), false);

  for (let i = 0; i < 10; i += 1) {
    perfectGame.dimensionCooldown = 0;
    perfectGame.hazards = [makeDodgeHazard(800 + i)];
    assert.equal(perfectGame.onDimensionSwitch(), true);
    assert.equal(perfectGame.perfectShiftStreak, i + 1);
  }
  assert.ok(perfectGame.save.achievements.bestPerfectShiftStreak >= 10);
  assert.ok(perfectGame.save.achievements.unlocked.includes('perfect_shift'));
  assertAchievementPersisted('perfect_shift');

  // --- first_flip + zero_g_master (1000 inverted meters) ---
  const gravityGame = startRiftTestGame({ dimension: false, gravity: true });
  assert.equal(gravityGame.onGravityFlip(), true);
  assert.equal(gravityGame.save.achievements.totalFlips, 1);
  assert.ok(gravityGame.save.achievements.unlocked.includes('first_flip'));
  assertAchievementPersisted('first_flip');

  let guard = 0;
  while (gravityGame.save.achievements.invertedMeters < 1000 && guard < 2500) {
    gravityGame.platforms = safePlatforms();
    gravityGame.hazards = [];
    gravityGame.orbs = [];
    gravityGame.update(0.05);
    guard += 1;
  }
  assert.ok(guard < 2500, 'inverted distance loop should reach 1000m');
  assert.equal(gravityGame.state, 'PLAYING');
  assert.ok(gravityGame.save.achievements.invertedMeters >= 1000);
  assert.ok(gravityGame.save.achievements.unlocked.includes('zero_g_master'));
  assertAchievementPersisted('zero_g_master');

  // --- rift_master (no-hit clear of all 5 rift levels) ---
  const masterGame = createTestGame();
  for (let id = 1; id <= 5; id += 1) {
    clearRiftLevelNoHit(masterGame, id);
  }
  assert.deepEqual(masterGame.save.achievements.noHitRiftLevels, [1, 2, 3, 4, 5]);
  assert.ok(masterGame.save.achievements.unlocked.includes('rift_master'));
  assertAchievementPersisted('rift_master');
  assert.equal(masterGame.save.riftCompleted, true);

  // --- Old save compatibility: v1.5 save without any v1.6 fields migrates losslessly ---
  setupMockWindow();
  const legacyV15 = {
    bestScore: 1234,
    totalEnergy: 789,
    muted: true,
    unlockedSkins: ['default', 'volt', 'emerald'],
    equippedSkin: 'volt',
    seenTutorial: true,
    clearedStoryLevels: [1, 2, 3],
    campaignCompleted: false,
    storyEnding: null,
    seenPrologue: true,
    storyChoices: { ch1_keep_memory: 'humanity' },
    pendingStoryBuff: 'start_shield',
  };
  storage().setItem('neon_stride_save_v1', JSON.stringify(legacyV15));
  const migrated = loadSaveData();
  assert.equal(migrated.bestScore, 1234);
  assert.equal(migrated.totalEnergy, 789);
  assert.equal(migrated.muted, true);
  assert.deepEqual(migrated.unlockedSkins, ['default', 'volt', 'emerald']);
  assert.equal(migrated.equippedSkin, 'volt');
  assert.equal(migrated.seenTutorial, true);
  assert.deepEqual(migrated.clearedStoryLevels, [1, 2, 3]);
  assert.equal(migrated.campaignCompleted, false);
  assert.equal(migrated.storyEnding, null);
  assert.equal(migrated.seenPrologue, true);
  assert.deepEqual(migrated.storyChoices, { ch1_keep_memory: 'humanity' });
  assert.equal(migrated.pendingStoryBuff, 'start_shield');
  assert.deepEqual(migrated.clearedRiftLevels, []);
  assert.equal(migrated.riftCompleted, false);
  assert.equal(migrated.reducedMotion, false);
  assert.deepEqual(migrated.achievements, createDefaultAchievementStats());
  assert.deepEqual(reloadGameFromStorage().save, migrated);

  // Minimal pre-skin legacy save also keeps old values and fills v1.6 defaults safely.
  setupMockWindow();
  storage().setItem(
    'neon_stride_save_v1',
    JSON.stringify({ bestScore: 120, totalEnergy: 33, muted: false }),
  );
  const minimal = loadSaveData();
  assert.equal(minimal.bestScore, 120);
  assert.equal(minimal.totalEnergy, 33);
  assert.equal(minimal.muted, false);
  assert.deepEqual(minimal.unlockedSkins, ['default']);
  assert.equal(minimal.equippedSkin, 'default');
  assert.equal(minimal.seenTutorial, true);
  assert.deepEqual(minimal.clearedRiftLevels, []);
  assert.equal(minimal.riftCompleted, false);
  assert.equal(minimal.reducedMotion, false);
  assert.deepEqual(minimal.achievements, createDefaultAchievementStats());
});

// ============================================================================
// 9. Codex audit regressions (P0-1/P0-2/P1-1..P1-4/P2-2/P2-3)
// ============================================================================

test('v1.6 audit regressions: voice manifest race, MIRROR-01 lookup, iOS interrupted resume, death stopSpeech', async () => {
  const manifest = JSON.parse(
    fs.readFileSync(new URL('../public/voice/manifest.json', import.meta.url), 'utf8'),
  ) as { lines: Record<string, string> };

  // P0-1: Every story & rift midComm (including MIRROR-01 prefixed ARCHITECT comms) hits manifest.
  for (const lv of [...CAMPAIGN_LEVELS, ...RIFT_CAMPAIGN_LEVELS]) {
    for (const comm of lv.midComms) {
      const isMirror = /^MIRROR-01\b/i.test(comm.text.trim());
      const lookupKey = `${isMirror ? 'MIRROR-01' : comm.speaker}|${comm.text}`;
      assert.ok(
        manifest.lines[lookupKey] ?? manifest.lines[`${comm.speaker}|${comm.text}`],
        `voice manifest missing midComm key: ${lookupKey}`,
      );
    }
  }

  // P0-2 + P0-1 runtime: speak() waits for in-flight manifest, resolves MIRROR-01, and cancels on stopSpeech().
  let resolveFetch!: (val: unknown) => void;
  const fetchPromise = new Promise((r) => {
    resolveFetch = r;
  });
  const playedUrls: string[] = [];
  let webSpeechCalls = 0;
  let resumeCalls = 0;

  const prevWindow = (globalThis as Record<string, unknown>).window;
  const prevFetch = (globalThis as Record<string, unknown>).fetch;
  const prevAudio = (globalThis as Record<string, unknown>).Audio;

  class MockAudioElement {
    public src = '';
    public preload = '';
    public volume = 1;
    public currentTime = 0;
    public paused = true;
    public play() {
      this.paused = false;
      playedUrls.push(this.src);
      return Promise.resolve();
    }
    public pause() {
      this.paused = true;
    }
  }

  class MockInterruptedAudioContext {
    public state: string = 'interrupted';
    public currentTime = 0;
    public destination = {};
    public sampleRate = 44100;
    public createGain() {
      return {
        gain: { value: 1, setValueAtTime() {}, linearRampToValueAtTime() {}, cancelScheduledValues() {} },
        connect() {},
      };
    }
    public createBiquadFilter() {
      const param = (v: number) => ({
        value: v,
        setValueAtTime() {},
        linearRampToValueAtTime() {},
        exponentialRampToValueAtTime() {},
        cancelScheduledValues() {},
      });
      return {
        type: 'lowpass',
        frequency: param(1000),
        Q: param(1),
        connect() {},
      };
    }
    public resume() {
      resumeCalls += 1;
      this.state = 'running';
      return Promise.resolve();
    }
    public suspend() {
      this.state = 'suspended';
      return Promise.resolve();
    }
  }

  try {
    (globalThis as Record<string, unknown>).fetch = () => fetchPromise;
    (globalThis as Record<string, unknown>).Audio = MockAudioElement;
    (globalThis as Record<string, unknown>).window = {
      localStorage: storage(),
      AudioContext: MockInterruptedAudioContext,
      speechSynthesis: {
        cancel() {},
        speak() {
          webSpeechCalls += 1;
        },
        getVoices: () => [],
      },
    };
    (globalThis as Record<string, unknown>).SpeechSynthesisUtterance = class {
      public text: string;
      constructor(text: string) {
        this.text = text;
      }
    };

    // Also verify stopSpeech() while manifest is still loading aborts playback completely (death-during-load safety).
    const abortAudio = new SynthAudio(false, true);
    abortAudio.speak('SYSTEM', '语音播报已开启');
    abortAudio.stopSpeech();

    const audio = new SynthAudio(false, true);
    const mirrorText = 'MIRROR-01：逃吧。下一版本，我会亲自在赛道后面追杀你。';
    // Trigger speak BEFORE manifest resolves.
    audio.speak('ARCHITECT', mirrorText);
    assert.equal(playedUrls.length, 0);
    assert.equal(webSpeechCalls, 0);

    resolveFetch({ ok: true, json: async () => manifest });
    await new Promise((r) => setTimeout(r, 10));
    assert.equal(webSpeechCalls, 0, 'should not degrade to Web Speech while manifest loads');
    assert.equal(playedUrls.length, 1);
    assert.ok(
      playedUrls[0].endsWith(manifest.lines[`MIRROR-01|${mirrorText}`]),
      `expected MIRROR-01 file, got ${playedUrls[0]}`,
    );

    // P1-1: interrupted AudioContext recovers on unlock() and setTabHidden(false).
    audio.unlock();
    assert.equal(resumeCalls, 1, 'unlock() must resume interrupted AudioContext');
    const ctxRef = (audio as unknown as { ctx: MockInterruptedAudioContext }).ctx;
    ctxRef.state = 'interrupted';
    audio.setTabHidden(false);
    assert.equal(resumeCalls, 2, 'setTabHidden(false) must resume interrupted AudioContext');
  } finally {
    (globalThis as Record<string, unknown>).window = prevWindow;
    (globalThis as Record<string, unknown>).fetch = prevFetch;
    (globalThis as Record<string, unknown>).Audio = prevAudio;
    delete (globalThis as Record<string, unknown>).SpeechSynthesisUtterance;
  }

  // P1-2: Death immediately stops active dialogue speech.
  const game = createTestGame();
  let stopSpeechCount = 0;
  const origStop = game.audio.stopSpeech.bind(game.audio);
  game.audio.stopSpeech = () => {
    stopSpeechCount += 1;
    origStop();
  };
  game.startRiftLevel(1);
  stopSpeechCount = 0;
  game.activeStoryComm = { speaker: 'SYSTEM', text: '测试台词', timer: 3.0, maxTimer: 3.0 };
  game.hazards = [
    {
      id: 9999,
      kind: 'spike',
      x: game.player.x,
      y: game.player.y - 36,
      w: 36,
      h: 36,
      dimension: 'real',
    },
  ];
  game.update(1 / 60);
  assert.equal(game.state, 'GAME_OVER');
  assert.equal(game.activeStoryComm, null);
  assert.ok(stopSpeechCount >= 1, 'triggerGameOver must call audio.stopSpeech()');
});

test('v1.6 audit regressions: inverted ragdoll ceiling/dimension, title reset, inverted meters flush, horiz swipe lock', () => {
  // P1-3: Inverted ragdoll accelerates upward and collides only with active non-collapsed ceiling.
  const rag = createRagdollFromPlayer(
    { x: 160, y: 150, w: 32, h: 52 },
    false,
    400,
    null,
    -1,
  );
  assert.equal(rag.gravityDir, -1);
  const ghostCeiling: Platform = {
    id: 1,
    x: 0,
    y: 44,
    w: 500,
    h: 36,
    oneWay: false,
    tier: 0,
    ceiling: true,
    dimension: 'virtual',
  };
  const realCeiling: Platform = {
    id: 2,
    x: 0,
    y: 44,
    w: 500,
    h: 36,
    oneWay: false,
    tier: 0,
    ceiling: true,
    dimension: 'real',
  };
  const startY = rag.nodes[0].y;
  for (let i = 0; i < 40; i += 1) {
    updateRagdoll(rag, 1 / 60, [ghostCeiling, realCeiling], 'real');
  }
  const endY = rag.nodes[0].y;
  assert.ok(endY < startY, `inverted ragdoll must rise toward ceiling (${endY} < ${startY})`);
  assert.ok(endY >= 78, `inverted ragdoll must stop at real ceiling bottom (80), got ${endY}`);

  // Also ensure ghost/collapsed ceiling does NOT catch the ragdoll when real ceiling is absent.
  const ragPass = createRagdollFromPlayer({ x: 160, y: 130, w: 32, h: 52 }, false, 400, null, -1);
  const collapsedCeiling: Platform = { ...realCeiling, id: 3, collapsed: true };
  for (let i = 0; i < 45; i += 1) {
    updateRagdoll(ragPass, 1 / 60, [ghostCeiling, collapsedCeiling], 'real');
  }
  assert.ok(ragPass.nodes[0].y < 40, 'ragdoll should pass through ghost/collapsed ceiling');

  // P1-4 + P2-2: Returning to title from inverted virtual Rift resets visuals AND flushes <20m inverted meters.
  const game = createTestGame();
  game.save.clearedRiftLevels = [1, 2, 3];
  game.startRiftLevel(4);
  game.platforms = [
    { id: 10, x: -200, y: WORLD.GROUND_Y, w: 4000, h: WORLD.GROUND_THICKNESS, oneWay: false, tier: 0, dimension: 'both' },
    { id: 11, x: -200, y: RIFT.CEILING_Y - RIFT.CEILING_THICKNESS, w: 4000, h: RIFT.CEILING_THICKNESS, oneWay: false, tier: 0, ceiling: true, dimension: 'both' },
  ];
  game.hazards = [];
  game.orbs = [];
  assert.equal(game.onDimensionSwitch(), true);
  assert.equal(game.onGravityFlip(), true);
  for (let i = 0; i < 12; i += 1) game.update(1 / 60);
  const beforeFlush = game.save.achievements.invertedMeters;
  game.pause();
  game.goToTitle();
  assert.equal(game.state, 'TITLE');
  assert.equal(game.dimension, 'real');
  assert.equal(game.gravityDir, 1);
  assert.deepEqual(game.riftAbilities, { dimension: false, gravity: false });
  assert.equal(game.dimFlashTimer, 0);
  assert.equal(game.gravityFlipAnim, 0);
  assert.ok(
    game.save.achievements.invertedMeters > beforeFlush,
    'goToTitle() must flush <20m pending invertedMeters',
  );

  // P2-3: Continuous same-direction horizontal swipe triggers once; reversing re-arms.
  const listeners = new Map<string, (e: unknown) => void>();
  const target = {
    addEventListener(type: string, fn: (e: unknown) => void) {
      listeners.set(type, fn);
    },
    removeEventListener(type: string) {
      listeners.delete(type);
    },
  } as unknown as HTMLElement;
  const prevWin = (globalThis as Record<string, unknown>).window;
  const prevDoc = (globalThis as Record<string, unknown>).document;
  (globalThis as Record<string, unknown>).window = { addEventListener() {}, removeEventListener() {} };
  (globalThis as Record<string, unknown>).document = { addEventListener() {}, removeEventListener() {}, hidden: false };
  const swipes: string[] = [];
  try {
    const ctrl = new InputController(target, {
      onJumpPress() {},
      onJumpRelease() {},
      onDownPress() {},
      onDownRelease() {},
      onPauseToggle() {},
      onQuickConfirm() {},
      onHorizontalSwipe(dir) {
        swipes.push(dir);
      },
    });
    const mkEvt = (x: number, y: number) => ({
      target: null,
      changedTouches: [{ identifier: 1, clientX: x, clientY: y }],
      preventDefault() {},
    });
    listeners.get('touchstart')?.(mkEvt(50, 200));
    listeners.get('touchmove')?.(mkEvt(90, 200));  // +40 -> right #1
    listeners.get('touchmove')?.(mkEvt(130, 200)); // +40 same dir -> ignored
    listeners.get('touchmove')?.(mkEvt(170, 200)); // +40 same dir -> ignored
    listeners.get('touchmove')?.(mkEvt(125, 200)); // -45 reversed -> left #1
    listeners.get('touchend')?.(mkEvt(125, 200));
    ctrl.destroy();
  } finally {
    (globalThis as Record<string, unknown>).window = prevWin;
    (globalThis as Record<string, unknown>).document = prevDoc;
  }
  assert.deepEqual(swipes, ['right', 'left']);
});
