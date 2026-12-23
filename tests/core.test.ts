import assert from 'node:assert/strict';
import test from 'node:test';
import {
  ChunkGenerator,
  FULL_JUMP_AIR_TIME,
  MAX_JUMP_HEIGHT,
  validateChunkReachability,
} from '../src/chunks.ts';
import {
  computeTargetSpeedForScore,
  getDifficultyIndexForScore,
  NeonRunnerGame,
  rectsOverlap,
  shrinkRect,
} from '../src/game.ts';
import { PHYSICS, THEMES, WORLD, type GameState } from '../src/types.ts';

function mulberry32(seed: number): () => number {
  let t = seed;
  return () => {
    t += 0x6d2b79f5;
    let r = Math.imul(t ^ (t >>> 15), 1 | t);
    r ^= r + Math.imul(r ^ (r >>> 7), 61 | r);
    return ((r ^ (r >>> 14)) >>> 0) / 4294967296;
  };
}

if (typeof globalThis.window === 'undefined') {
  const store = new Map<string, string>();
  (globalThis as unknown as { window: unknown }).window = {
    localStorage: {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => {
        store.set(k, v);
      },
    },
  };
}

test('each color-coded difficulty tier holds one steady speed and steps up cleanly on color change', () => {
  assert.equal(getDifficultyIndexForScore(0), 0);
  assert.equal(getDifficultyIndexForScore(799), 0);
  assert.equal(getDifficultyIndexForScore(800), 1);
  assert.equal(getDifficultyIndexForScore(1799), 1);
  assert.equal(getDifficultyIndexForScore(1800), 2);
  assert.equal(getDifficultyIndexForScore(3000), 3);
  assert.equal(getDifficultyIndexForScore(6000), 3, 'High score must remain in LV.4 APEX rather than wrapping back');

  // Speed remains strictly constant within each tier
  assert.equal(computeTargetSpeedForScore(0), computeTargetSpeedForScore(799));
  assert.equal(computeTargetSpeedForScore(800), computeTargetSpeedForScore(1799));
  assert.equal(computeTargetSpeedForScore(1800), computeTargetSpeedForScore(2999));
  assert.equal(computeTargetSpeedForScore(3000), computeTargetSpeedForScore(9999));

  // Speed steps up cleanly across tiers
  const s1 = computeTargetSpeedForScore(0);
  const s2 = computeTargetSpeedForScore(800);
  const s3 = computeTargetSpeedForScore(1800);
  const s4 = computeTargetSpeedForScore(3000);
  assert.equal(s1, PHYSICS.BASE_SPEED);
  assert.ok(s2 > s1 + 40);
  assert.ok(s3 > s2 + 40);
  assert.ok(s4 > s3 + 40);
  assert.equal(s4, PHYSICS.MAX_SPEED);
});

test('tier heights are comfortably below max single-jump height', () => {
  const tier1Rise = WORLD.GROUND_Y - WORLD.TIER1_Y;
  const tier2Rise = WORLD.TIER1_Y - WORLD.TIER2_Y;
  assert.ok(tier1Rise < MAX_JUMP_HEIGHT * 0.75);
  assert.ok(tier2Rise < MAX_JUMP_HEIGHT * 0.75);
  assert.ok(FULL_JUMP_AIR_TIME > 0.55);
});

test('all generated chunks pass reachability and hazard reaction spacing across all 4 difficulty tiers', () => {
  const gen = new ChunkGenerator();
  const rng = mulberry32(42);

  for (let tierIdx = 0; tierIdx < THEMES.length; tierIdx++) {
    const tier = THEMES[tierIdx];
    let x = 0;
    for (let i = 0; i < 120; i++) {
      const chunk = gen.generateNext(x, tier.minScore + 100, tier.speed, tierIdx, rng);
      const report = validateChunkReachability(chunk, tier.speed);
      assert.equal(
        report.ok,
        true,
        `Tier LV.${tier.level} chunk ${chunk.name} failed at speed=${tier.speed}: ${report.reason}`,
      );
      x = chunk.endX;
    }
  }
});

test('forgiving hitbox shrinks symmetrically and preserves center', () => {
  const raw = { x: 100, y: 200, w: 50, h: 50 };
  const shrunk = shrinkRect(raw, 0.2);
  assert.equal(shrunk.x, 105);
  assert.equal(shrunk.y, 205);
  assert.equal(shrunk.w, 40);
  assert.equal(shrunk.h, 40);
  assert.equal(rectsOverlap(shrunk, { x: 100, y: 200, w: 4, h: 50 }), false);
});

test('reward loop: timed Neon Shield expires after duration, refreshes on overcharge, and saves from hazard hit', () => {
  const game = new NeonRunnerGame({
    onStateChange: () => {},
    onHudUpdate: () => {},
    onMilestone: () => {},
    onSaveChange: () => {},
  });

  game.startRun();
  assert.equal(game.shieldActive, false);

  // Collect 10 orbs -> timed shield activates for SHIELD_DURATION + +100 bonus
  for (let i = 0; i < PHYSICS.SHIELD_CHARGE_COST; i++) {
    game.collectOrbReward(200, 300);
  }
  assert.equal(game.shieldActive, true);
  assert.equal(game.shieldTimer, PHYSICS.SHIELD_DURATION);
  assert.equal(game.shieldCharge, 0);
  assert.ok(game.comboMultiplier >= 3);
  const scoreAfterShield = game.getScore();
  assert.ok(scoreAfterShield >= PHYSICS.SHIELD_BONUS_SCORE + 10 * PHYSICS.ORB_SCORE_BONUS);

  // Advance time slightly so shield ticks down, then collect 10 more orbs -> refreshes timer + Overcharge +200
  game.platforms = [{ id: 1, x: -200, y: WORLD.GROUND_Y, w: 6000, h: WORLD.GROUND_THICKNESS, oneWay: false, tier: 0 }];
  game.player.standingPlatformId = 1;
  for (let i = 0; i < 60; i++) {
    game.hazards = [];
    game.orbs = [];
    game.update(0.05); // 3.0s elapsed
  }
  assert.ok(game.shieldTimer < PHYSICS.SHIELD_DURATION - 2.5);

  for (let i = 0; i < PHYSICS.SHIELD_CHARGE_COST; i++) {
    game.collectOrbReward(200, 300);
  }
  assert.equal(game.shieldTimer, PHYSICS.SHIELD_DURATION, 'Overcharge should refresh shield timer to full duration');
  assert.ok(game.getScore() >= scoreAfterShield + PHYSICS.OVERCHARGE_BONUS_SCORE);

  // Place a spike directly on the player -> shield absorbs it, destroys hazard, player survives!
  const pRect = game.getPlayerVisualRect();
  game.hazards = [
    {
      id: 777,
      kind: 'spike',
      x: pRect.x + 2,
      y: pRect.y + 4,
      w: 28,
      h: 36,
      baseY: pRect.y + 4,
      bobAmp: 0,
      bobPhase: 0,
    },
  ];
  game.update(0.016);
  assert.equal(game.state, 'PLAYING', 'Shield should prevent Game Over on hazard hit');
  assert.equal(game.shieldActive, false, 'Shield should be consumed');
  assert.ok(game.invulnTimer > 0.5, 'Player should gain brief post-shield invulnerability');
  assert.equal(game.hazards.some((h) => h.id === 777), false, 'Collided hazard should be shattered');

  // Verify shield expires naturally after SHIELD_DURATION if not hit
  for (let i = 0; i < PHYSICS.SHIELD_CHARGE_COST; i++) {
    game.collectOrbReward(200, 300);
  }
  assert.equal(game.shieldActive, true);
  game.platforms = [{ id: 2, x: -200, y: WORLD.GROUND_Y, w: 20000, h: WORLD.GROUND_THICKNESS, oneWay: false, tier: 0 }];
  game.player.standingPlatformId = 2;
  for (let i = 0; i < Math.ceil((PHYSICS.SHIELD_DURATION + 0.2) / 0.05); i++) {
    game.hazards = [];
    game.orbs = [];
    game.update(0.05);
  }
  assert.equal(game.shieldActive, false, 'Shield should expire cleanly after SHIELD_DURATION');
  assert.equal(game.shieldTimer, 0);
});

test('core gameplay: hold-to-slide works on both touch and keyboard, jump interrupts slide, and floating rail drops through', () => {
  const states: GameState[] = [];
  const game = new NeonRunnerGame({
    onStateChange: (s) => states.push(s),
    onHudUpdate: () => {},
    onMilestone: () => {},
    onSaveChange: () => {},
  });

  game.startRun();
  // Safe flat runway for slide-hold duration check
  game.hazards = [];
  game.platforms = [{ id: 10, x: -200, y: WORLD.GROUND_Y, w: 12000, h: WORLD.GROUND_THICKNESS, oneWay: false, tier: 0 }];
  game.player.standingPlatformId = 10;

  // Touch swipe down & hold: stays sliding continuously past minimum slide duration
  game.onDownPress('touch');
  assert.equal(game.player.sliding, true);
  assert.ok(WORLD.GROUND_Y - game.getPlayerVisualRect().y < 36);
  for (let i = 0; i < 30; i++) game.update(0.05); // 1.5s elapsed while finger held
  assert.equal(game.player.sliding, true, 'Touch swipe-and-hold must stay sliding continuously');

  // Releasing finger stands up immediately on next update
  game.onDownRelease();
  game.update(0.016);
  assert.equal(game.player.sliding, false, 'Releasing touch hold should exit slide');

  // Keyboard hold behaves identically, and jumping interrupts slide immediately
  game.onDownPress('keyboard');
  for (let i = 0; i < 20; i++) game.update(0.05); // 1.0s held
  assert.equal(game.player.sliding, true, 'Keyboard hold must stay sliding continuously');
  game.onJumpPress('keyboard');
  assert.equal(game.player.sliding, false);
  assert.equal(game.player.grounded, false);
  game.onDownRelease();

  game.player.grounded = true;
  game.player.y = WORLD.TIER1_Y;
  game.player.vy = 0;
  game.player.standingOneWay = true;
  game.player.standingPlatformId = 999;
  game.onDownPress('touch');
  assert.equal(game.player.grounded, false);
  assert.equal(game.player.dropThroughPlatformId, 999);
  assert.ok(game.player.vy >= PHYSICS.DROP_THROUGH_VELOCITY);

  game.togglePause();
  game.togglePause();
  assert.deepEqual(states, ['PLAYING', 'PAUSED', 'PLAYING']);
});
