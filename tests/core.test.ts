import assert from 'node:assert/strict';
import test from 'node:test';
import { LEAD_MELODY, PROGRESSION, SynthAudio } from '../src/audio.ts';
import {
  ChunkGenerator,
  extractChunkTail,
  FULL_JUMP_AIR_TIME,
  MAX_JUMP_HEIGHT,
  nextTierSpeedForIndex,
  validateChunkReachability,
  validateChunkSeam,
  validateChunkSequence,
  validateDynamicAcceleratingSequence,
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
import { SKINS } from '../src/skins.ts';
import { loadSaveData } from '../src/storage.ts';
import { PHYSICS, THEMES, WORLD, type GameState, type SkinId } from '../src/types.ts';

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

      for (const fps of [30, 60, 90, 120]) {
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

test('regression(blur-visibility): blur->visibilitychange, visibilitychange->blur, and blur-only all preserve full jump without stuck keys', () => {
  const doc = globalThis.document as unknown as { hidden: boolean };

  const runJumpScenario = (
    mode: 'normal_long' | 'normal_short' | 'blur_then_vis' | 'vis_then_blur' | 'blur_only',
  ): { peakHeight: number; autoJumpedAfterLand: boolean; stuckHeld: boolean } => {
    const target = new FakeEventTarget();
    const game = new NeonRunnerGame({
      onStateChange: () => {},
      onHudUpdate: () => {},
      onMilestone: () => {},
      onSaveChange: () => {},
    });
    const controller = new InputController(target as unknown as HTMLElement, {
      onJumpPress: (source) => game.onJumpPress(source),
      onJumpRelease: (reason) => game.onJumpRelease(reason),
      onDownPress: (source) => game.onDownPress(source),
      onDownRelease: (reason) => game.onDownRelease(reason),
      onPauseToggle: () => game.togglePause(),
      onQuickConfirm: () => game.onQuickConfirm(),
      onSystemInterrupt: () => {
        if (game.state === 'PLAYING') game.pause();
      },
    });
    game.setHeldStateProvider(() => controller.getHeldState());

    game.startRun();
    game.platforms = [{ id: 1, x: -200, y: WORLD.GROUND_Y, w: 30000, h: WORLD.GROUND_THICKNESS, oneWay: false, tier: 0 }];
    game.player.standingPlatformId = 1;
    game.hazards = [];
    game.orbs = [];

    // Press Space to begin long jump
    fakeWindowTarget.dispatch('keydown', { code: 'Space', repeat: false, target: null, preventDefault: () => {} });

    let minY = game.player.y;
    for (let frame = 0; frame < 45; frame++) {
      if (frame === 4) {
        if (mode === 'normal_short') {
          fakeWindowTarget.dispatch('keyup', { code: 'Space', target: null, preventDefault: () => {} });
        } else if (mode === 'blur_then_vis') {
          fakeWindowTarget.dispatch('blur', {});
          doc.hidden = true;
          fakeDocumentTarget.dispatch('visibilitychange', {});
          assert.equal(game.state, 'PAUSED');
          doc.hidden = false;
          fakeDocumentTarget.dispatch('visibilitychange', {});
          game.resume();
        } else if (mode === 'vis_then_blur') {
          doc.hidden = true;
          fakeDocumentTarget.dispatch('visibilitychange', {});
          fakeWindowTarget.dispatch('blur', {});
          assert.equal(game.state, 'PAUSED');
          doc.hidden = false;
          fakeDocumentTarget.dispatch('visibilitychange', {});
          game.resume();
        } else if (mode === 'blur_only') {
          fakeWindowTarget.dispatch('blur', {});
          assert.equal(game.state, 'PAUSED');
          game.resume();
        }
      }
      game.update(1 / 60);
      minY = Math.min(minY, game.player.y);
      if (frame > 6 && game.player.grounded) break;
    }

    // Step 5 more frames after landing to ensure no spurious auto-jump fires
    let autoJumpedAfterLand = false;
    for (let i = 0; i < 5; i++) {
      game.update(1 / 60);
      if (!game.player.grounded) autoJumpedAfterLand = true;
    }

    const stuckHeld = controller.getHeldState().jumpHeld || controller.getHeldState().downHeld || game.player.jumpHeld || game.player.downHeld;
    controller.destroy();
    doc.hidden = false;
    return { peakHeight: WORLD.GROUND_Y - minY, autoJumpedAfterLand, stuckHeld };
  };

  const full = runJumpScenario('normal_long');
  const shortHop = runJumpScenario('normal_short');
  const blurThenVis = runJumpScenario('blur_then_vis');
  const visThenBlur = runJumpScenario('vis_then_blur');
  const blurOnly = runJumpScenario('blur_only');

  assert.ok(full.peakHeight > 110, `Expected full jump height > 110, got ${full.peakHeight}`);
  assert.ok(shortHop.peakHeight < full.peakHeight - 20, `Normal short hop must still cut jump height (${shortHop.peakHeight} vs ${full.peakHeight})`);

  assert.ok(Math.abs(blurThenVis.peakHeight - full.peakHeight) < 0.5, `blur->visibilitychange shortened jump: ${blurThenVis.peakHeight} vs ${full.peakHeight}`);
  assert.ok(Math.abs(visThenBlur.peakHeight - full.peakHeight) < 0.5, `visibilitychange->blur shortened jump: ${visThenBlur.peakHeight} vs ${full.peakHeight}`);
  assert.ok(Math.abs(blurOnly.peakHeight - full.peakHeight) < 0.5, `blur-only shortened jump: ${blurOnly.peakHeight} vs ${full.peakHeight}`);

  assert.equal(blurThenVis.autoJumpedAfterLand, false, 'Must not auto-jump after landing');
  assert.equal(blurThenVis.stuckHeld, false, 'Must not leave keys stuck after blur->visibilitychange');
  assert.equal(visThenBlur.stuckHeld, false, 'Must not leave keys stuck after visibilitychange->blur');
  assert.equal(blurOnly.stuckHeld, false, 'Must not leave keys stuck after blur-only');

  // Verify holding slide across blur->visibilitychange does NOT leave slide stuck on resume
  const target = new FakeEventTarget();
  const slideGame = new NeonRunnerGame({
    onStateChange: () => {},
    onHudUpdate: () => {},
    onMilestone: () => {},
    onSaveChange: () => {},
  });
  const slideInput = new InputController(target as unknown as HTMLElement, {
    onJumpPress: (source) => slideGame.onJumpPress(source),
    onJumpRelease: (reason) => slideGame.onJumpRelease(reason),
    onDownPress: (source) => slideGame.onDownPress(source),
    onDownRelease: (reason) => slideGame.onDownRelease(reason),
    onPauseToggle: () => slideGame.togglePause(),
    onQuickConfirm: () => slideGame.onQuickConfirm(),
    onSystemInterrupt: () => {
      if (slideGame.state === 'PLAYING') slideGame.pause();
    },
  });
  slideGame.setHeldStateProvider(() => slideInput.getHeldState());
  slideGame.startRun();
  slideGame.platforms = [{ id: 1, x: -200, y: WORLD.GROUND_Y, w: 30000, h: WORLD.GROUND_THICKNESS, oneWay: false, tier: 0 }];
  slideGame.player.standingPlatformId = 1;
  slideGame.hazards = [];
  slideGame.orbs = [];

  fakeWindowTarget.dispatch('keydown', { code: 'ArrowDown', repeat: false, target: null, preventDefault: () => {} });
  for (let i = 0; i < 30; i++) slideGame.update(1 / 60); // > min slide duration
  assert.equal(slideGame.player.sliding, true);

  fakeWindowTarget.dispatch('blur', {});
  doc.hidden = true;
  fakeDocumentTarget.dispatch('visibilitychange', {});
  doc.hidden = false;
  fakeDocumentTarget.dispatch('visibilitychange', {});
  slideGame.resume();
  slideGame.update(1 / 60);
  assert.equal(slideGame.player.downHeld, false, 'downHeld must be cleared after blur');
  assert.equal(slideGame.player.sliding, false, 'Player must not stay stuck sliding after blur resume');
  slideInput.destroy();
});

test('regression(seam-and-dynamic-accel): cross-chunk seam validator rejects tight seams and dynamic frame-by-frame acceleration passes across 30/60/90/120fps', () => {
  // 1. Verify validateChunkSeam catches an unsafe tight seam across chunk boundaries
  const prevChunk: GeneratedChunk = {
    name: 'mock_prev',
    startX: 0,
    endX: 400,
    platforms: [{ id: 1, x: 0, y: WORLD.GROUND_Y, w: 400, h: WORLD.GROUND_THICKNESS, oneWay: false, tier: 0 }],
    hazards: [{ id: 2, kind: 'spike', x: 350, y: WORLD.GROUND_Y - 34, w: 26, h: 34, baseY: WORLD.GROUND_Y - 34, bobAmp: 0, bobPhase: 0 }],
    orbs: [],
  };
  const tightNext: GeneratedChunk = {
    name: 'mock_tight_next',
    startX: 400,
    endX: 800,
    platforms: [{ id: 3, x: 400, y: WORLD.GROUND_Y, w: 400, h: WORLD.GROUND_THICKNESS, oneWay: false, tier: 0 }],
    hazards: [{ id: 4, kind: 'spike', x: 430, y: WORLD.GROUND_Y - 34, w: 26, h: 34, baseY: WORLD.GROUND_Y - 34, bobAmp: 0, bobPhase: 0 }],
    orbs: [],
  };
  const prevTail = extractChunkTail(prevChunk);
  const badSeam = validateChunkSeam(prevTail, tightNext, THEMES[0].speed, THEMES[1].speed);
  assert.equal(badSeam.ok, false, 'Seam validator must reject hazards placed only 54px apart across boundary');

  // Fallback respects prevTail seam clearance
  const gen = new ChunkGenerator();
  const safeFallback = gen.createSafeFallbackChunk(400, THEMES[0].speed, 0, prevTail);
  assert.equal(
    validateChunkSeam(prevTail, safeFallback, THEMES[0].speed, THEMES[1].speed).ok,
    true,
    'Safe fallback chunk must satisfy cross-chunk seam clearance',
  );

  // 2. Dynamic frame-by-frame tier-up acceleration across pre-generated chunks at 30/60/90/120 FPS
  for (const seed of [11, 42, 2026]) {
    for (let tierIdx = 0; tierIdx < THEMES.length - 1; tierIdx++) {
      const fromTier = THEMES[tierIdx];
      const toTier = THEMES[tierIdx + 1];
      const seqGen = new ChunkGenerator();
      const rng = mulberry32(seed + tierIdx * 97);

      const seq: GeneratedChunk[] = [seqGen.createStartChunk()];
      let x = seq[0].endX;
      for (let i = 0; i < 12; i++) {
        const c = seqGen.generateNext(x, fromTier.minScore + 200, fromTier.speed, tierIdx, rng);
        seq.push(c);
        x = c.endX;
      }

      // Trigger tier-up acceleration mid-sequence inside already pre-generated chunks
      const tierUpAtX = seq[3].startX + 120;
      for (const fps of [30, 60, 90, 120]) {
        const res = validateDynamicAcceleratingSequence(seq, fromTier.speed, toTier.speed, tierUpAtX, 1 / fps);
        assert.equal(
          res.ok,
          true,
          `Dynamic accel LV.${fromTier.level}->LV.${toTier.level} failed (seed=${seed}, ${fps}fps): ${res.reason}`,
        );
      }
    }
  }
});

test('audio: 16-bar Synthwave engine runs all tiers, delay/reverb/sidechain graph, and gameplay SFX without invalid ramps', async () => {
  assert.equal(PROGRESSION.length, 16, 'Expected 16-bar two-section chord progression');
  assert.equal(LEAD_MELODY.length, 16, 'Lead melody must match 16-bar progression');
  for (let i = 0; i < 16; i++) {
    assert.equal(LEAD_MELODY[i].length, 8, `Bar ${i} lead must have 8 eighth-note slots`);
    assert.ok(PROGRESSION[i].pad.length >= 4 && PROGRESSION[i].arp.length >= 5);
  }

  // Minimal Web Audio API mock enforcing strict positive values for exponentialRampToValueAtTime
  const makeParam = (initial = 1) => ({
    value: initial,
    setValueAtTime(v: number) {
      assert.ok(Number.isFinite(v), `Non-finite audio param value: ${v}`);
      this.value = v;
    },
    linearRampToValueAtTime(v: number) {
      assert.ok(Number.isFinite(v), `Non-finite linear ramp value: ${v}`);
      this.value = v;
    },
    exponentialRampToValueAtTime(v: number) {
      assert.ok(Number.isFinite(v) && v > 0, `exponentialRampToValueAtTime requires > 0, got ${v}`);
      this.value = v;
    },
    cancelScheduledValues() {},
  });

  let createdNodes = 0;
  let scheduledSteps = 0;
  let activeIntervalFn: (() => void) | null = null;
  let fakeNow = 0;

  class MockAudioContext {
    public state: 'running' | 'suspended' = 'running';
    public sampleRate = 44100;
    public destination = { connect() {} };
    public get currentTime(): number {
      return fakeNow;
    }
    public suspend(): Promise<void> {
      this.state = 'suspended';
      return Promise.resolve();
    }
    public resume(): Promise<void> {
      this.state = 'running';
      return Promise.resolve();
    }
    public createGain() {
      createdNodes++;
      return { gain: makeParam(1), connect() {} };
    }
    public createBiquadFilter() {
      createdNodes++;
      return { type: 'lowpass', frequency: makeParam(1000), Q: makeParam(1), connect() {} };
    }
    public createDynamicsCompressor() {
      createdNodes++;
      return {
        threshold: makeParam(-15),
        knee: makeParam(14),
        ratio: makeParam(3),
        attack: makeParam(0.01),
        release: makeParam(0.15),
        connect() {},
      };
    }
    public createDelay() {
      createdNodes++;
      return { delayTime: makeParam(0.3), connect() {} };
    }
    public createConvolver() {
      createdNodes++;
      return { buffer: null as unknown, connect() {} };
    }
    public createBuffer(channels: number, length: number, sampleRate: number) {
      const data = Array.from({ length: channels }, () => new Float32Array(length));
      return { sampleRate, getChannelData: (ch: number) => data[ch] };
    }
    public createOscillator() {
      createdNodes++;
      return {
        type: 'sine',
        frequency: makeParam(440),
        detune: makeParam(0),
        connect() {},
        start() {
          scheduledSteps++;
        },
        stop() {},
      };
    }
    public createBufferSource() {
      createdNodes++;
      return {
        buffer: null as unknown,
        connect() {},
        start() {
          scheduledSteps++;
        },
        stop() {},
      };
    }
  }

  const win = globalThis.window as unknown as {
    AudioContext?: unknown;
    setInterval?: (fn: () => void, ms: number) => number;
    clearInterval?: (id: number) => void;
  };
  const prevAudioCtx = win.AudioContext;
  const prevSetInterval = win.setInterval;
  const prevClearInterval = win.clearInterval;

  win.AudioContext = MockAudioContext;
  win.setInterval = (fn: () => void) => {
    activeIntervalFn = fn;
    return 1;
  };
  win.clearInterval = () => {
    activeIntervalFn = null;
  };

  try {
    const audio = new SynthAudio(false);
    audio.startBgm(0, 'menu');
    assert.ok(activeIntervalFn !== null, 'Menu BGM scheduler must start');

    // Step across menu + all 4 tiers covering all 256 steps (16 bars) + jump/slide/orb/SFX
    for (let tier = 0; tier < THEMES.length; tier++) {
      audio.setBgmMode('playing');
      audio.setBgmTier(tier);
      audio.setSlideModulation(tier % 2 === 1);
      audio.playJump();
      audio.playSlide();
      audio.playDropThrough();
      audio.playLand();
      audio.playOrb(tier * 2);
      audio.playMilestone();
      audio.playReward();
      audio.playShieldBreak();
      audio.playCrash();
      audio.playUiClick();

      // Advance 64 steps per tier -> 256 total steps (full 16-bar loop)
      for (let tick = 0; tick < 80; tick++) {
        fakeNow += 0.1;
        activeIntervalFn?.();
      }
    }

    assert.ok(createdNodes > 500 && scheduledSteps > 300, 'Expected active multi-layer synth synthesis');
    assert.equal(audio.getDebugState().tier, 3);

    // Mute and tabHidden cleanly suspend and pause scheduler
    audio.setTabHidden(true);
    assert.equal(activeIntervalFn, null);
    audio.setTabHidden(false);
    await Promise.resolve();
    assert.ok(activeIntervalFn !== null);
    audio.stopBgm();
    assert.equal(activeIntervalFn, null);
  } finally {
    win.AudioContext = prevAudioCtx;
    win.setInterval = prevSetInterval;
    win.clearInterval = prevClearInterval;
  }
});

test('meta loop(skin shop): migrates legacy save, enforces energy cost, unlocks/equips without double-charging, and preserves hitbox', () => {
  // 1. Legacy save without unlockedSkins / equippedSkin migrates cleanly
  window.localStorage.setItem(
    'neon_stride_save_v1',
    JSON.stringify({ bestScore: 1200, totalEnergy: 55, muted: false }),
  );
  const migrated = loadSaveData();
  assert.deepEqual(migrated.unlockedSkins, ['default']);
  assert.equal(migrated.equippedSkin, 'default');
  assert.equal(migrated.totalEnergy, 55);

  const game = new NeonRunnerGame({
    onStateChange: () => {},
    onHudUpdate: () => {},
    onMilestone: () => {},
    onSaveChange: () => {},
  });

  assert.equal(game.hasAffordableSkin(), true, '55 energy should afford volt (40)');
  assert.equal(game.getNextUnlockableSkin()?.id, 'volt');

  // 2. Story-locked skin returns story_locked before required level is cleared; insufficient energy returns insufficient once story-unlocked
  const lockedRes = game.selectOrBuySkin('crimson');
  assert.equal(lockedRes.ok, false);
  assert.equal(lockedRes.status, 'story_locked');

  game.save = { ...game.save, clearedStoryLevels: [1, 2, 3, 4] };
  const failRes = game.selectOrBuySkin('crimson');
  assert.equal(failRes.ok, false);
  assert.equal(failRes.status, 'insufficient');
  assert.equal(game.save.totalEnergy, 55);
  assert.equal(game.save.equippedSkin, 'default');

  // 3. Invalid skin id is rejected cleanly
  const badRes = game.selectOrBuySkin('not_a_skin' as SkinId);
  assert.equal(badRes.ok, false);
  assert.equal(badRes.status, 'invalid');

  // 4. Buying volt deducts cost once, unlocks and equips it
  const voltDef = SKINS.find((s) => s.id === 'volt');
  assert.ok(voltDef);
  const buyRes = game.selectOrBuySkin('volt');
  assert.equal(buyRes.ok, true);
  assert.equal(buyRes.status, 'unlocked');
  assert.equal(game.save.totalEnergy, 55 - voltDef.cost);
  assert.equal(game.save.equippedSkin, 'volt');
  assert.ok(game.save.unlockedSkins.includes('volt'));
  assert.equal(game.hasAffordableSkin(), false);

  // 5. Switching back to default and re-equipping volt does NOT deduct energy again
  const eqDefault = game.selectOrBuySkin('default');
  assert.equal(eqDefault.status, 'equipped');
  const eqVoltAgain = game.selectOrBuySkin('volt');
  assert.equal(eqVoltAgain.status, 'equipped');
  assert.equal(game.save.totalEnergy, 55 - voltDef.cost);

  // 6. Reloading from localStorage preserves unlocked & equipped skin
  const reloaded = loadSaveData();
  assert.equal(reloaded.equippedSkin, 'volt');
  assert.ok(reloaded.unlockedSkins.includes('volt'));

  // 7. Equipping a skin must never change player visual/hurtbox dimensions
  const voltBox = game.getPlayerHurtbox();
  game.selectOrBuySkin('default');
  const defaultBox = game.getPlayerHurtbox();
  assert.deepEqual(voltBox, defaultBox);
});

function startNearMissRun(safe: boolean) {
  const game = new NeonRunnerGame({
    onStateChange: () => {},
    onHudUpdate: () => {},
    onMilestone: () => {},
    onSaveChange: () => {},
  });

  game.startRun();
  game.platforms = [{ id: 1, x: -200, y: WORLD.GROUND_Y, w: 20000, h: WORLD.GROUND_THICKNESS, oneWay: false, tier: 0 }];
  game.player.standingPlatformId = 1;
  game.orbs = [];

  const vis = game.getPlayerVisualRect();
  // The safe obstacle clears the player's head by 3px. Both enter the margin first.
  const y = safe ? vis.y - 35 : vis.y + 4;
  game.hazards = [
    { id: 888, kind: 'spike', x: vis.x + vis.w + 3, y, w: 24, h: 32, baseY: y, bobAmp: 0, bobPhase: 0 },
  ];
  const fresh = { ...game.hazards[0] };
  game.update(0.001);
  assert.equal(game.state, 'PLAYING');
  assert.equal(game.nearMissCount, 0);
  assert.equal(game.bonusScore, 0);
  return { game, fresh };
}

test('near-miss: a fatal collision after entering the margin earns nothing', () => {
  const { game } = startNearMissRun(false);
  game.update(0.05);
  assert.equal(game.state, 'GAME_OVER');
  assert.equal(game.nearMissCount, 0);
  assert.equal(game.bonusScore, 0);
});

test('near-miss: shield absorption removes the candidate without a delayed reward', () => {
  const { game } = startNearMissRun(false);
  game.shieldTimer = PHYSICS.SHIELD_DURATION;
  game.update(0.05);
  assert.equal(game.state, 'PLAYING');
  assert.equal(game.shieldTimer, 0);
  assert.equal(game.hazards.length, 0);
  for (let i = 0; i < 20; i++) game.update(0.05);
  assert.equal(game.nearMissCount, 0);
  assert.equal(game.bonusScore, 0);
});

test('near-miss: award once on full clearance and allow ID reuse after culling', () => {
  const { game, fresh } = startNearMissRun(true);
  const spike = game.hazards[0];
  for (let i = 0; i < 3; i++) game.update(0.05);
  assert.ok(spike.x + spike.w > game.player.x);
  assert.equal(game.bonusScore, 0);
  game.update(0.016);
  assert.ok(spike.x + spike.w <= game.player.x);
  assert.equal(game.bonusScore, PHYSICS.NEAR_MISS_BONUS);
  for (let i = 0; i < 20; i++) game.update(0.05);
  assert.ok(!game.hazards.includes(spike));
  assert.equal(game.nearMissCount, 1);
  assert.equal(game.bonusScore, PHYSICS.NEAR_MISS_BONUS);
  game.hazards.push(fresh);
  for (let i = 0; i < 4; i++) game.update(0.05);
  assert.equal(game.nearMissCount, 2);
  assert.equal(game.bonusScore, 2 * PHYSICS.NEAR_MISS_BONUS);
});

test('near-miss: restarting discards pending candidates', () => {
  const { game, fresh } = startNearMissRun(true);
  const spike = game.hazards[0];
  game.startRun();
  assert.ok(!game.hazards.includes(spike));
  game.hazards = [{ ...fresh, x: game.player.x - fresh.w - 20 }];
  game.update(0.016);
  assert.equal(game.nearMissCount, 0);
  assert.equal(game.bonusScore, 0);
});

test('juice: first-run tutorial, tier color blend and beat bounds', () => {
  window.localStorage.setItem(
    'neon_stride_save_v1',
    JSON.stringify({ bestScore: 0, totalEnergy: 0, muted: false, seenTutorial: false }),
  );
  const game = new NeonRunnerGame({
    onStateChange: () => {},
    onHudUpdate: () => {},
    onMilestone: () => {},
    onSaveChange: () => {},
  });

  game.startRun();
  assert.equal(game.shouldShowTutorialHints(), true, 'Fresh player should see first-run tutorial hints');

  // Crossing into LV.2 initiates smooth themeBlend < 1 and finishes within 0.65s
  game.hazards = [];
  game.bonusScore += 800;
  game.update(0.016);
  assert.equal(game.themeIndex, 1);
  assert.equal(game.prevThemeIndex, 0);
  assert.equal(game.themeBlend, 0);
  for (let i = 0; i < 20; i++) game.update(0.05);
  assert.equal(game.themeBlend, 1);

  // Beat pulse is cleanly bounded in [0, 1]
  const pulse = game.audio.getBeatPulse();
  assert.ok(pulse >= 0 && pulse <= 1);
});
