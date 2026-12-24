import assert from 'node:assert/strict';
import test from 'node:test';
import {
  ChunkGenerator,
  FULL_JUMP_AIR_TIME,
  MAX_JUMP_HEIGHT,
  nextTierSpeedForIndex,
  validateChunkReachability,
  validateChunkSequence,
  verifyNoShieldPhysicsRoute,
  type GeneratedChunk,
} from '../src/chunks.ts';
import {
  computeTargetSpeedForScore,
  getDifficultyIndexForScore,
  NeonRunnerGame,
  rectsOverlap,
  shrinkRect,
} from '../src/game.ts';
import { InputController } from '../src/input.ts';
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

class FakeEventTarget {
  private listeners = new Map<string, Set<(e: unknown) => void>>();
  public addEventListener(type: string, fn: (e: unknown) => void): void {
    let set = this.listeners.get(type);
    if (!set) {
      set = new Set();
      this.listeners.set(type, set);
    }
    set.add(fn);
  }
  public removeEventListener(type: string, fn: (e: unknown) => void): void {
    this.listeners.get(type)?.delete(fn);
  }
  public dispatch(type: string, event: unknown): void {
    for (const fn of this.listeners.get(type) ?? []) {
      fn(event);
    }
  }
}

const fakeWindowTarget = new FakeEventTarget();
const fakeDocumentTarget = new FakeEventTarget();

if (typeof globalThis.window === 'undefined') {
  const store = new Map<string, string>();
  (globalThis as unknown as { window: unknown }).window = {
    localStorage: {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => {
        store.set(k, v);
      },
    },
    addEventListener: fakeWindowTarget.addEventListener.bind(fakeWindowTarget),
    removeEventListener: fakeWindowTarget.removeEventListener.bind(fakeWindowTarget),
  };
}

if (typeof globalThis.document === 'undefined') {
  (globalThis as unknown as { document: unknown }).document = {
    hidden: false,
    addEventListener: fakeDocumentTarget.addEventListener.bind(fakeDocumentTarget),
    removeEventListener: fakeDocumentTarget.removeEventListener.bind(fakeDocumentTarget),
  };
}

// --- Original baseline unit tests (all preserved) ---

test('each color-coded difficulty tier holds one steady speed and steps up cleanly on color change', () => {
  assert.equal(getDifficultyIndexForScore(0), 0);
  assert.equal(getDifficultyIndexForScore(799), 0);
  assert.equal(getDifficultyIndexForScore(800), 1);
  assert.equal(getDifficultyIndexForScore(1799), 1);
  assert.equal(getDifficultyIndexForScore(1800), 2);
  assert.equal(getDifficultyIndexForScore(3000), 3);
  assert.equal(getDifficultyIndexForScore(6000), 3, 'High score must remain in LV.4 APEX rather than wrapping back');

  assert.equal(computeTargetSpeedForScore(0), computeTargetSpeedForScore(799));
  assert.equal(computeTargetSpeedForScore(800), computeTargetSpeedForScore(1799));
  assert.equal(computeTargetSpeedForScore(1800), computeTargetSpeedForScore(2999));
  assert.equal(computeTargetSpeedForScore(3000), computeTargetSpeedForScore(9999));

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
    const nextSpeed = nextTierSpeedForIndex(tierIdx);
    let x = 0;
    for (let i = 0; i < 60; i++) {
      const chunk = gen.generateNext(x, tier.minScore + 100, tier.speed, tierIdx, rng);
      const report = validateChunkReachability(chunk, tier.speed, nextSpeed);
      assert.equal(
        report.ok,
        true,
        `Tier LV.${tier.level} chunk ${chunk.name} failed at speed=${tier.speed}..${nextSpeed}: ${report.reason}`,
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

  for (let i = 0; i < PHYSICS.SHIELD_CHARGE_COST; i++) {
    game.collectOrbReward(200, 300);
  }
  assert.equal(game.shieldActive, true);
  assert.equal(game.shieldTimer, PHYSICS.SHIELD_DURATION);
  assert.equal(game.shieldCharge, 0);
  assert.ok(game.comboMultiplier >= 3);
  const scoreAfterShield = game.getScore();
  assert.ok(scoreAfterShield >= PHYSICS.SHIELD_BONUS_SCORE + 10 * PHYSICS.ORB_SCORE_BONUS);

  game.platforms = [{ id: 1, x: -200, y: WORLD.GROUND_Y, w: 6000, h: WORLD.GROUND_THICKNESS, oneWay: false, tier: 0 }];
  game.player.standingPlatformId = 1;
  for (let i = 0; i < 60; i++) {
    game.hazards = [];
    game.orbs = [];
    game.update(0.05);
  }
  assert.ok(game.shieldTimer < PHYSICS.SHIELD_DURATION - 2.5);

  for (let i = 0; i < PHYSICS.SHIELD_CHARGE_COST; i++) {
    game.collectOrbReward(200, 300);
  }
  assert.equal(game.shieldTimer, PHYSICS.SHIELD_DURATION, 'Overcharge should refresh shield timer to full duration');
  assert.ok(game.getScore() >= scoreAfterShield + PHYSICS.OVERCHARGE_BONUS_SCORE);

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
  game.hazards = [];
  game.platforms = [{ id: 10, x: -200, y: WORLD.GROUND_Y, w: 12000, h: WORLD.GROUND_THICKNESS, oneWay: false, tier: 0 }];
  game.player.standingPlatformId = 10;

  game.onDownPress('touch');
  assert.equal(game.player.sliding, true);
  assert.ok(WORLD.GROUND_Y - game.getPlayerVisualRect().y < 36);
  for (let i = 0; i < 30; i++) game.update(0.05);
  assert.equal(game.player.sliding, true, 'Touch swipe-and-hold must stay sliding continuously');

  game.onDownRelease();
  game.update(0.016);
  assert.equal(game.player.sliding, false, 'Releasing touch hold should exit slide');

  game.onDownPress('keyboard');
  for (let i = 0; i < 20; i++) game.update(0.05);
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

// --- New regression tests for stability fixes ---

test('regression(pause): pausing mid-long-jump preserves full jump height and freezes elapsedTime/drone motion', () => {
  const measurePeakHeight = (pauseMidJump: boolean, keepHoldingOnResume: boolean): number => {
    let heldJump = false;
    const game = new NeonRunnerGame({
      onStateChange: () => {},
      onHudUpdate: () => {},
      onMilestone: () => {},
      onSaveChange: () => {},
    });
    game.setHeldStateProvider(() => ({ jumpHeld: heldJump, downHeld: false }));
    game.startRun();
    game.platforms = [{ id: 1, x: -200, y: WORLD.GROUND_Y, w: 20000, h: WORLD.GROUND_THICKNESS, oneWay: false, tier: 0 }];
    game.player.standingPlatformId = 1;
    game.hazards = [
      { id: 50, kind: 'drone', x: 700, y: 290, w: 42, h: 24, baseY: 290, bobAmp: 4, bobPhase: 0.5 },
    ];
    game.orbs = [];

    heldJump = true;
    game.onJumpPress('keyboard');

    let minY = game.player.y;
    for (let step = 0; step < 30; step++) {
      if (pauseMidJump && step === 4) {
        const pausedElapsed = game.elapsedTime;
        const pausedDroneY = game.hazards[0].y;
        const pausedPlayerY = game.player.y;

        game.pause();
        if (!keepHoldingOnResume) heldJump = false;
        for (let p = 0; p < 25; p++) {
          game.update(0.05);
        }
        assert.equal(game.elapsedTime, pausedElapsed, 'elapsedTime must remain strictly frozen while paused');
        assert.equal(game.hazards[0].y, pausedDroneY, 'Hazard oscillation must remain strictly frozen while paused');
        assert.equal(game.player.y, pausedPlayerY, 'Player Y must remain frozen while paused');
        game.resume();
      }
      game.update(1 / 60);
      minY = Math.min(minY, game.player.y);
      if (game.player.vy >= 0) break;
    }
    return WORLD.GROUND_Y - minY;
  };

  const baselineHeight = measurePeakHeight(false, true);
  const pausedHeldHeight = measurePeakHeight(true, true);
  const pausedReleasedHeight = measurePeakHeight(true, false);

  assert.ok(Math.abs(pausedHeldHeight - baselineHeight) < 0.5, `Expected full jump when holding through pause (${pausedHeldHeight} vs ${baselineHeight})`);
  assert.ok(Math.abs(pausedReleasedHeight - baselineHeight) < 0.5, `Expected full jump when key released during pause (${pausedReleasedHeight} vs ${baselineHeight})`);
});

test('regression(input): ignores key-repeat on P/Esc, prevents multi-touch hijacking, and releases cleanly on cancel/blur', () => {
  const target = new FakeEventTarget();
  let pauseCount = 0;
  let jumpCount = 0;
  let downPressCount = 0;
  let downReleaseCount = 0;

  const controller = new InputController(target as unknown as HTMLElement, {
    onJumpPress: () => { jumpCount++; },
    onJumpRelease: () => {},
    onDownPress: () => { downPressCount++; },
    onDownRelease: () => { downReleaseCount++; },
    onPauseToggle: () => { pauseCount++; },
    onQuickConfirm: () => {},
  });

  // 1. Key repeat on P and Escape must not repeatedly toggle pause
  fakeWindowTarget.dispatch('keydown', { code: 'KeyP', repeat: false, target: null, preventDefault: () => {} });
  fakeWindowTarget.dispatch('keydown', { code: 'KeyP', repeat: true, target: null, preventDefault: () => {} });
  fakeWindowTarget.dispatch('keydown', { code: 'Escape', repeat: true, target: null, preventDefault: () => {} });
  assert.equal(pauseCount, 1);

  // 2. Multi-touch: finger 1 swipes down to hold slide; finger 2 touching/swiping up must NOT overwrite finger 1
  target.dispatch('touchstart', {
    target: null,
    changedTouches: [{ identifier: 1, clientX: 100, clientY: 200 }],
    preventDefault: () => {},
  });
  target.dispatch('touchmove', {
    target: null,
    changedTouches: [{ identifier: 1, clientX: 100, clientY: 240 }],
    preventDefault: () => {},
  });
  assert.equal(downPressCount, 1);
  assert.equal(controller.getHeldState().downHeld, true);

  // Secondary finger 2 touches & swipes up + cancels -> must be ignored
  target.dispatch('touchstart', {
    target: null,
    changedTouches: [{ identifier: 2, clientX: 250, clientY: 200 }],
    preventDefault: () => {},
  });
  target.dispatch('touchmove', {
    target: null,
    changedTouches: [{ identifier: 2, clientX: 250, clientY: 140 }],
    preventDefault: () => {},
  });
  target.dispatch('touchcancel', {
    target: null,
    changedTouches: [{ identifier: 2, clientX: 250, clientY: 140 }],
    preventDefault: () => {},
  });
  assert.equal(jumpCount, 0, 'Secondary finger swipe must not hijack primary touch gesture');
  assert.equal(controller.getHeldState().downHeld, true, 'Secondary finger cancel must not release primary slide');

  // Primary finger 1 touchcancel cleanly releases slide
  target.dispatch('touchcancel', {
    target: null,
    changedTouches: [{ identifier: 1, clientX: 100, clientY: 240 }],
    preventDefault: () => {},
  });
  assert.equal(downReleaseCount, 1);
  assert.equal(controller.getHeldState().downHeld, false);

  // 3. Window blur clears held keyboard keys
  fakeWindowTarget.dispatch('keydown', { code: 'ArrowDown', repeat: false, target: null, preventDefault: () => {} });
  assert.equal(controller.getHeldState().downHeld, true);
  fakeWindowTarget.dispatch('blur', {});
  assert.equal(controller.getHeldState().downHeld, false);
  assert.equal(downReleaseCount, 2);

  controller.destroy();
});

test('regression(state): GAME_OVER executes hitstop before restartCooldown and restart/title resets all run state cleanly', () => {
  const game = new NeonRunnerGame({
    onStateChange: () => {},
    onHudUpdate: () => {},
    onMilestone: () => {},
    onSaveChange: () => {},
  });

  game.startRun();
  for (let i = 0; i < 6; i++) game.collectOrbReward(200, 300);
  assert.ok(game.comboCount > 0 && game.floatingTexts.length > 0);

  // Force fatal spike hit
  const pRect = game.getPlayerVisualRect();
  game.hazards = [
    { id: 901, kind: 'spike', x: pRect.x + 2, y: pRect.y + 4, w: 28, h: 36, baseY: pRect.y + 4, bobAmp: 0, bobPhase: 0 },
  ];
  game.update(0.016);

  assert.equal(game.state, 'GAME_OVER');
  assert.equal(game.hitstopTimer, PHYSICS.HITSTOP_DURATION);
  assert.equal(game.audio.getDebugState().mode, 'menu');

  // During hitstop, hitstopTimer ticks down while restartCooldown holds steady
  const initialCooldown = game.restartCooldown;
  game.update(0.02);
  assert.ok(game.hitstopTimer < PHYSICS.HITSTOP_DURATION, 'hitstopTimer must actively count down in GAME_OVER');
  assert.equal(game.restartCooldown, initialCooldown, 'restartCooldown should wait until hitstop completes');

  // Finish hitstop + advance -> restartCooldown now decrements
  game.update(0.05);
  game.update(0.05);
  assert.equal(game.hitstopTimer, 0);
  assert.ok(game.restartCooldown < initialCooldown);

  // Return to title resets all transient run state cleanly
  game.goToTitle();
  assert.equal(game.state, 'TITLE');
  assert.equal(game.comboCount, 0);
  assert.equal(game.comboMultiplier, 1);
  assert.equal(game.shieldTimer, 0);
  assert.equal(game.shieldCharge, 0);
  assert.equal(game.hitstopTimer, 0);
  assert.equal(game.shakeTimer, 0);
  assert.equal(game.particles.length, 0);
  assert.equal(game.floatingTexts.length, 0);
  assert.equal(game.audio.getDebugState().mode, 'menu');

  // Mute sync across pause/resume
  game.toggleMute();
  assert.equal(game.audio.getDebugState().muted, true);
  game.startRun();
  assert.equal(game.audio.getDebugState().muted, true);
  assert.equal(game.audio.getDebugState().mode, 'playing');
  game.pause();
  assert.equal(game.audio.getDebugState().mode, 'menu');
  game.resume();
  assert.equal(game.audio.getDebugState().mode, 'playing');
  assert.equal(game.audio.getDebugState().muted, true);
});

test('regression(chunks): all 8 patterns, safe fallback, cross-chunk seams, tier-up acceleration, and 30/60/120fps routes are shield-free solvable', () => {
  const allPatterns = [
    'warmup_hurdles',
    'slide_gate_run',
    'rail_choice',
    'abyss_hop',
    'sky_bridge_over_abyss',
    'double_tier_climb',
    'drone_gauntlet',
    'drop_dive_combo',
  ];

  // 1. Every individual pattern + fallback chunk passes at current speed AND next-tier speed across 30/60/120fps
  for (let tierIdx = 0; tierIdx < THEMES.length; tierIdx++) {
    const tier = THEMES[tierIdx];
    const nextSpeed = nextTierSpeedForIndex(tierIdx);
    const gen = new ChunkGenerator();
    const rng = mulberry32(100 + tierIdx);

    const fallback = gen.createSafeFallbackChunk(0, tier.speed, tierIdx);
    assert.equal(validateChunkReachability(fallback, tier.speed, nextSpeed).ok, true, 'Safe fallback must always pass');

    for (const pattern of allPatterns) {
      const chunk = gen.buildNamedPattern(pattern, 0, tier.speed, tierIdx, rng);
      const report = validateChunkReachability(chunk, tier.speed, nextSpeed);
      assert.equal(report.ok, true, `Pattern ${pattern} failed at LV.${tier.level}: ${report.reason}`);

      for (const fps of [30, 60, 120]) {
        const dt = 1 / fps;
        const simCurr = verifyNoShieldPhysicsRoute(chunk.platforms, chunk.hazards, chunk.startX, chunk.endX, tier.speed, dt);
        assert.equal(simCurr.ok, true, `Pattern ${pattern} failed at LV.${tier.level} ${fps}fps: ${simCurr.reason}`);
        if (nextSpeed > tier.speed) {
          const simNext = verifyNoShieldPhysicsRoute(chunk.platforms, chunk.hazards, chunk.startX, chunk.endX, nextSpeed, dt);
          assert.equal(simNext.ok, true, `Pattern ${pattern} failed after tier-up to ${nextSpeed} at ${fps}fps: ${simNext.reason}`);
        }
      }
    }
  }

  // 2. Fixed-seed continuous multi-chunk sequences validate cross-chunk seams under both current and next-tier speeds
  for (const seed of [7, 42, 2026]) {
    for (let tierIdx = 0; tierIdx < THEMES.length; tierIdx++) {
      const tier = THEMES[tierIdx];
      const nextSpeed = nextTierSpeedForIndex(tierIdx);
      const gen = new ChunkGenerator();
      const rng = mulberry32(seed + tierIdx * 31);

      const seq: GeneratedChunk[] = [gen.createStartChunk()];
      let cursorX = seq[0].endX;
      for (let i = 0; i < 20; i++) {
        const next = gen.generateNext(cursorX, tier.minScore + 150, tier.speed, tierIdx, rng);
        seq.push(next);
        cursorX = next.endX;
      }

      const seqCurr = validateChunkSequence(seq, tier.speed, 1 / 60);
      assert.equal(seqCurr.ok, true, `Seed ${seed} LV.${tier.level} seam failed: ${seqCurr.reason}`);
      if (nextSpeed > tier.speed) {
        const seqNext = validateChunkSequence(seq, nextSpeed, 1 / 60);
        assert.equal(seqNext.ok, true, `Seed ${seed} LV.${tier.level} tier-up seam failed: ${seqNext.reason}`);
      }
    }
  }
});
