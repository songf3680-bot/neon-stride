import assert from 'node:assert/strict';
import test from 'node:test';
import {
  ChunkGenerator,
  MAX_JUMP_HEIGHT,
  minRunwayForSpeed,
  minSeamClearance,
  nextTierSpeedForIndex,
  validateChunkReachability,
  validateChunkSeam,
  validateChunkSequence,
  validateDynamicAcceleratingSequence,
  verifyNoShieldPhysicsRoute,
  type ChunkTailState,
} from '../src/chunks.ts';
import {
  SURPRISE_EVENT_FIRST_DELAY,
  SURPRISE_EVENT_MAX_INTERVAL,
  SURPRISE_EVENT_MIN_INTERVAL,
  SURPRISE_EVENTS,
  getSurpriseEventDef,
  pickSurpriseEventKind,
  type SurpriseEventKind,
} from '../src/events.ts';
import { NeonRunnerGame } from '../src/game.ts';
import { loadSaveData } from '../src/storage.ts';
import {
  PHYSICS,
  THEMES,
  WORLD,
  isOverheadHazard,
  type Hazard,
  type HazardKind,
  type SaveData,
} from '../src/types.ts';

interface StorageStub {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
  clear(): void;
}

const memoryStorage = new Map<string, string>();
if (typeof globalThis.window === 'undefined') {
  (globalThis as unknown as { window: unknown }).window = {
    localStorage: {
      getItem: (key: string) => memoryStorage.get(key) ?? null,
      setItem: (key: string, value: string) => {
        memoryStorage.set(key, value);
      },
      removeItem: (key: string) => {
        memoryStorage.delete(key);
      },
      clear: () => memoryStorage.clear(),
    } satisfies StorageStub,
  };
}

function storage(): StorageStub {
  return (globalThis as unknown as { window: { localStorage: StorageStub } }).window.localStorage;
}

function mulberry32(seed: number): () => number {
  let t = seed;
  return () => {
    t += 0x6d2b79f5;
    let r = Math.imul(t ^ (t >>> 15), 1 | t);
    r ^= r + Math.imul(r ^ (r >>> 7), 61 | r);
    return ((r ^ (r >>> 14)) >>> 0) / 4294967296;
  };
}

function makeGame(milestones: string[] = []): NeonRunnerGame {
  return new NeonRunnerGame({
    onStateChange: () => {},
    onHudUpdate: () => {},
    onMilestone: (title) => milestones.push(title),
    onSaveChange: () => {},
  });
}

function makePlayingGame(milestones: string[] = []): NeonRunnerGame {
  const game = makeGame(milestones);
  game.startRun();
  game.hazards = [];
  game.orbs = [];
  return game;
}

function advanceSafe(game: NeonRunnerGame, steps: number, dt: number): void {
  for (let i = 0; i < steps; i += 1) {
    game.platforms = [
      { id: 10, x: -4000, y: WORLD.GROUND_Y, w: 40000, h: WORLD.GROUND_THICKNESS, oneWay: false, tier: 0 },
    ];
    game.hazards = [];
    game.orbs = [];
    game.update(dt);
  }
}

const NEW_PATTERN_KINDS: Record<string, HazardKind[]> = {
  twin_saw_gate: ['saw', 'saw'],
  sawmill_rush: ['saw', 'flame_vent'],
  tesla_torrent: ['tesla', 'pendulum'],
  reactor_bypass: ['flame_vent', 'pendulum'],
};

const NEW_PATTERNS = Object.keys(NEW_PATTERN_KINDS);
const NEW_PATTERNS_BY_TIER: readonly (readonly string[])[] = [
  [],
  ['twin_saw_gate', 'sawmill_rush', 'tesla_torrent'],
  NEW_PATTERNS,
  NEW_PATTERNS,
];
const FPS_SAMPLES = [20, 30, 60, 120];

test('new hazards: overhead classification, jump/slide clearability and >=140px spacing on every tier', () => {
  const overheadKinds: HazardKind[] = ['laser_low', 'drone', 'tesla', 'pendulum'];
  const groundKinds: HazardKind[] = ['spike', 'barrier', 'saw', 'flame_vent'];
  for (const kind of overheadKinds) assert.equal(isOverheadHazard(kind), true, kind);
  for (const kind of groundKinds) assert.equal(isOverheadHazard(kind), false, kind);

  for (let tier = 0; tier < THEMES.length; tier += 1) {
    const speed = THEMES[tier].speed;
    const envelope = nextTierSpeedForIndex(tier);
    for (const name of NEW_PATTERNS) {
      const chunk = new ChunkGenerator().buildNamedPattern(name, 0, speed, tier, mulberry32(42 + tier));
      assert.deepEqual(
        chunk.hazards.map((hazard) => hazard.kind),
        NEW_PATTERN_KINDS[name],
        `${name} tier ${tier} hazard kinds`,
      );

      for (const hazard of chunk.hazards) {
        if (isOverheadHazard(hazard.kind)) {
          assert.ok(hazard.y + hazard.h < WORLD.GROUND_Y, `${name} ${hazard.kind} must float above ground`);
          assert.ok(
            WORLD.GROUND_Y - (hazard.baseY + hazard.h + hazard.bobAmp) >= 32,
            `${name} ${hazard.kind} needs a readable slide gap`,
          );
        } else {
          assert.ok(hazard.h <= MAX_JUMP_HEIGHT, `${name} ${hazard.kind} must be jumpable`);
        }
      }

      const sorted = [...chunk.hazards].sort((a, b) => a.x - b.x);
      for (let i = 0; i + 1 < sorted.length; i += 1) {
        const clearance = sorted[i + 1].x - (sorted[i].x + sorted[i].w);
        assert.ok(clearance >= 140, `${name} tier ${tier}: ${clearance}px < 140px`);
      }

      const reach = validateChunkReachability(chunk, speed, envelope);
      assert.equal(reach.ok, true, `${name} tier ${tier}: ${reach.reason}`);
      for (const fps of FPS_SAMPLES) {
        const route = verifyNoShieldPhysicsRoute(
          chunk.platforms,
          chunk.hazards,
          chunk.startX,
          chunk.endX,
          speed,
          1 / fps,
        );
        assert.equal(route.ok, true, `${name} tier ${tier} @${fps}fps: ${route.reason}`);
      }
    }
  }
});

test('overhead seam clearance treats tesla/pendulum like existing slide hazards', () => {
  for (const speed of [PHYSICS.BASE_SPEED, 430, 500, PHYSICS.MAX_SPEED]) {
    for (const kind of ['tesla', 'pendulum'] as const) {
      const required = minSeamClearance(speed, kind);
      assert.equal(required, minSeamClearance(speed, 'laser_low'));
      assert.ok(required >= 195);

      const next = new ChunkGenerator().buildNamedPattern('twin_saw_gate', 0, speed, 0, mulberry32(7));
      const firstHazardX = next.hazards[0].x;
      const tightTail: ChunkTailState = {
        endX: 0,
        lastHazardEndX: firstHazardX - 100,
        lastHazardKind: kind,
        lastGapEndX: -Infinity,
      };
      assert.equal(validateChunkSeam(tightTail, next, speed).ok, false, `${kind} tight seam must reject`);

      const safeTail: ChunkTailState = {
        ...tightTail,
        lastHazardEndX: firstHazardX - required,
      };
      assert.equal(validateChunkSeam(safeTail, next, speed).ok, true, `${kind} exact seam must pass`);
    }
  }
});

test('trap terrain is fair: entry runway, no overlap with raised rails, reactor landing lane and exit runway', () => {
  for (let tier = 0; tier < THEMES.length; tier += 1) {
    const speed = THEMES[tier].speed;
    const envelope = nextTierSpeedForIndex(tier);
    for (const name of NEW_PATTERNS) {
      const chunk = new ChunkGenerator().buildNamedPattern(name, 0, speed, tier, mulberry32(90 + tier));
      const raised = chunk.platforms.filter((platform) => platform.tier > 0);
      const firstActionX = Math.min(
        ...chunk.hazards.map((hazard) => hazard.x),
        ...raised.map((platform) => platform.x),
      );
      assert.ok(
        firstActionX - chunk.startX >= Math.floor(minRunwayForSpeed(speed, tier) * 0.9),
        `${name} tier ${tier}: first action ${firstActionX - chunk.startX}px cuts entry runway`,
      );

      for (const platform of raised) {
        for (const hazard of chunk.hazards) {
          const overlapsX = hazard.x < platform.x + platform.w && hazard.x + hazard.w > platform.x;
          const overlapsY = hazard.y < platform.y + platform.h && hazard.y + hazard.h > platform.y;
          assert.equal(
            overlapsX && overlapsY,
            false,
            `${name} tier ${tier}: ${hazard.kind} intersects a raised platform`,
          );
        }
      }

      const last = [...chunk.hazards].sort((a, b) => a.x - b.x).at(-1);
      assert.ok(last, `${name} tier ${tier}: expected at least one hazard`);
      const requiredExit = Math.max(140, minSeamClearance(envelope, last.kind));
      assert.ok(
        chunk.endX - (last.x + last.w) >= requiredExit,
        `${name} tier ${tier}: exit runway ${chunk.endX - (last.x + last.w)}px < ${requiredExit}px`,
      );

      if (name === 'reactor_bypass') {
        const rail = raised.find((platform) => platform.tier === 1);
        assert.ok(rail && rail.oneWay, `reactor tier ${tier}: expected one-way raised rail`);
        const vent = chunk.hazards.find((hazard) => hazard.kind === 'flame_vent');
        const pendulum = chunk.hazards.find((hazard) => hazard.kind === 'pendulum');
        assert.ok(vent && pendulum, `reactor tier ${tier}: expected vent and pendulum`);
        assert.ok(
          vent.x >= rail.x && vent.x + vent.w <= rail.x + rail.w,
          `reactor tier ${tier}: rail must cover the flame vent`,
        );
        const railExitX = rail.x + rail.w;
        const landingLane = pendulum.x - railExitX;
        const requiredLane = minSeamClearance(envelope, 'pendulum');
        assert.ok(
          landingLane >= requiredLane,
          `reactor tier ${tier}: landing lane ${landingLane}px < required ${requiredLane}px`,
        );
        assert.ok(pendulum.x >= railExitX, `reactor tier ${tier}: pendulum must sit beyond the rail`);
      }
    }
  }
});

test('generator pools unlock traps by tier: LV1 legacy only, LV2 adds three patterns, LV3+ adds reactor bypass', () => {
  const sorted = (patterns: readonly string[]): string[] => [...patterns].sort();
  const legacy = ['warmup_hurdles', 'slide_gate_run', 'rail_choice'];
  const cases: { tier: number; score: number; expected: string[] }[] = [
    { tier: 0, score: 0, expected: sorted(legacy) },
    { tier: 0, score: 100, expected: sorted([...legacy, 'abyss_hop']) },
    {
      tier: 1,
      score: THEMES[1].minScore,
      expected: sorted([
        ...legacy,
        'abyss_hop',
        'sky_bridge_over_abyss',
        'double_tier_climb',
        ...NEW_PATTERNS_BY_TIER[1],
      ]),
    },
    {
      tier: 2,
      score: THEMES[2].minScore,
      expected: sorted([
        'slide_gate_run',
        'rail_choice',
        'abyss_hop',
        'sky_bridge_over_abyss',
        'double_tier_climb',
        'drone_gauntlet',
        'drop_dive_combo',
        ...NEW_PATTERNS_BY_TIER[2],
      ]),
    },
    {
      tier: 3,
      score: THEMES[3].minScore,
      expected: sorted([
        'abyss_hop',
        'sky_bridge_over_abyss',
        'double_tier_climb',
        'drone_gauntlet',
        'drop_dive_combo',
        'rail_choice',
        ...NEW_PATTERNS_BY_TIER[3],
      ]),
    },
  ];

  for (const { tier, score, expected } of cases) {
    const names = new Set<string>();
    for (let i = 0; i < 24; i += 1) {
      const generator = new ChunkGenerator();
      const chunk = generator.generateNext(0, score, THEMES[tier].speed, tier, () => i / 24 + 1e-6);
      names.add(chunk.name);
    }
    assert.deepEqual(
      [...names].sort(),
      expected,
      `tier ${tier} score ${score}: generated pool differs from the unlock contract`,
    );
  }
});

test('tiered generator sequences unlock new traps fairly and stay shield-free at 20/30/60/120 FPS', () => {
  for (let tier = 0; tier < THEMES.length; tier += 1) {
    const generator = new ChunkGenerator();
    const rng = mulberry32(700 + tier);
    const chunks = [];
    const names: string[] = [];
    let cursorX = 0;
    const score = tier === 0 ? 100 : THEMES[tier].minScore;
    for (let i = 0; i < 40; i += 1) {
      const chunk = generator.generateNext(cursorX, score, THEMES[tier].speed, tier, rng);
      chunks.push(chunk);
      names.push(chunk.name);
      cursorX = chunk.endX;
    }

    const unlockedNew = NEW_PATTERNS_BY_TIER[tier];
    for (const name of unlockedNew) {
      assert.ok(names.includes(name), `tier ${tier} generator pool must reach ${name}`);
    }
    for (const name of NEW_PATTERNS) {
      if (!unlockedNew.includes(name)) {
        assert.equal(names.includes(name), false, `tier ${tier} must not generate locked pattern ${name}`);
      }
    }
    for (let i = 1; i < names.length; i += 1) {
      assert.notEqual(names[i], names[i - 1], `tier ${tier} must not repeat the same pattern back-to-back`);
    }
    const seenKinds = new Set(chunks.flatMap((chunk) => chunk.hazards.map((hazard) => hazard.kind)));
    if (tier === 0) {
      for (const kind of ['saw', 'flame_vent', 'tesla', 'pendulum'] as const) {
        assert.equal(seenKinds.has(kind), false, 'LV1 must stay with the legacy trap set');
      }
    } else {
      for (const kind of ['saw', 'flame_vent', 'tesla', 'pendulum'] as const) {
        assert.ok(seenKinds.has(kind), `tier ${tier} must introduce all four new trap kinds`);
      }
    }

    for (const fps of FPS_SAMPLES) {
      const route = validateChunkSequence(chunks, THEMES[tier].speed, 1 / fps);
      assert.equal(route.ok, true, `tier ${tier} sequence @${fps}fps: ${route.reason}`);
    }
  }

  for (let tier = 0; tier < THEMES.length - 1; tier += 1) {
    const generator = new ChunkGenerator();
    const rng = mulberry32(9100 + tier);
    const chunks = [];
    let cursorX = 0;
    for (let i = 0; i < 18; i += 1) {
      const chunk = generator.generateNext(cursorX, THEMES[tier].minScore, THEMES[tier].speed, tier, rng);
      chunks.push(chunk);
      cursorX = chunk.endX;
    }
    const tierUpX = chunks[5].startX;
    for (const fps of FPS_SAMPLES) {
      const route = validateDynamicAcceleratingSequence(
        chunks,
        THEMES[tier].speed,
        THEMES[tier + 1].speed,
        tierUpX,
        1 / fps,
      );
      assert.equal(route.ok, true, `dynamic tier ${tier}->${tier + 1} @${fps}fps: ${route.reason}`);
    }
  }
});

test('surprise event catalog: four distinct kinds and random choice never repeats immediately', () => {
  assert.equal(SURPRISE_EVENTS.length, 4);
  assert.deepEqual(
    SURPRISE_EVENTS.map((event) => event.kind).sort(),
    ['aegis_surge', 'combo_frenzy', 'orb_rush', 'overdrive'],
  );
  for (const event of SURPRISE_EVENTS) {
    assert.equal(getSurpriseEventDef(event.kind).kind, event.kind);
    assert.ok(event.duration > 0 && event.duration <= 10);
    assert.match(event.color, /^#[0-9a-f]{6}$/i);
    assert.ok(event.name.length > 0 && event.description.length > 0);
  }

  const rng = mulberry32(20261226);
  let last: SurpriseEventKind | null = null;
  const seen = new Set<SurpriseEventKind>();
  for (let i = 0; i < 60; i += 1) {
    const next = pickSurpriseEventKind(rng, last);
    assert.notEqual(next, last);
    seen.add(next);
    last = next;
  }
  assert.equal(seen.size, 4);
  assert.equal(pickSurpriseEventKind(() => 0, 'orb_rush'), 'overdrive');
  assert.equal(pickSurpriseEventKind(() => 1, 'combo_frenzy'), 'combo_frenzy' === SURPRISE_EVENTS[3].kind ? 'aegis_surge' : SURPRISE_EVENTS[3].kind);
});

test('event lifecycle: first-trigger delay, freeze on pause, automatic expiry and state resets', () => {
  const milestones: string[] = [];
  const game = makeGame(milestones);
  game.setEventRng(mulberry32(17));
  assert.equal(game.triggerSurpriseEvent('orb_rush'), null, 'TITLE cannot trigger events');
  assert.equal(game.activeEvent, null);

  game.startRun();
  assert.equal(game.activeEvent, null);
  assert.equal(game.eventTimer, 0);
  assert.equal(game.eventTotalDuration, 0);
  assert.equal(game.eventBannerTimer, 0);
  assert.equal(game.nextEventTimer, SURPRISE_EVENT_FIRST_DELAY);

  advanceSafe(game, 155, 0.05);
  assert.equal(game.activeEvent, null, 'no event before the initial grace period');
  game.nextEventTimer = 0.04;
  game.hazards = [];
  game.orbs = [];
  game.update(0.05);
  assert.ok(game.activeEvent, 'auto trigger at nextEventTimer zero');
  const chosen = game.activeEvent as SurpriseEventKind;
  const def = getSurpriseEventDef(chosen);
  assert.equal(game.eventTotalDuration, def.duration);
  assert.equal(game.eventTimer, def.duration);
  assert.ok(game.eventBannerTimer > 0);
  assert.ok(
    game.nextEventTimer >= SURPRISE_EVENT_MIN_INTERVAL && game.nextEventTimer <= SURPRISE_EVENT_MAX_INTERVAL,
    `next interval ${game.nextEventTimer} out of range`,
  );
  assert.ok(milestones.some((line) => line.includes(`${def.code} // ${def.name}`)));

  const active = game.activeEvent;
  const timerBefore = game.eventTimer;
  const nextBefore = game.nextEventTimer;
  game.hazards = [];
  game.orbs = [];
  game.update(0.05);
  assert.equal(game.activeEvent, active);
  assert.ok(Math.abs(game.eventTimer - (timerBefore - 0.05)) < 1e-9);
  assert.ok(Math.abs(game.nextEventTimer - nextBefore) < 1e-9, 'next countdown waits while an event is active');

  game.pause();
  const frozen = {
    active: game.activeEvent,
    timer: game.eventTimer,
    total: game.eventTotalDuration,
    banner: game.eventBannerTimer,
    next: game.nextEventTimer,
  };
  for (let i = 0; i < 10; i += 1) game.update(0.5);
  assert.equal(game.activeEvent, frozen.active);
  assert.equal(game.eventTimer, frozen.timer);
  assert.equal(game.eventTotalDuration, frozen.total);
  assert.equal(game.eventBannerTimer, frozen.banner);
  assert.equal(game.nextEventTimer, frozen.next);
  assert.equal(game.triggerSurpriseEvent('overdrive'), null, 'PAUSED cannot trigger events');
  assert.equal(game.activeEvent, frozen.active);

  game.resume();
  game.hazards = [];
  game.orbs = [];
  game.update(0.05);
  assert.ok(game.eventTimer < frozen.timer);
  assert.ok(game.eventBannerTimer < frozen.banner);

  advanceSafe(game, 160, 0.05);
  assert.equal(game.activeEvent, null, 'event expires after its duration');
  assert.equal(game.eventTimer, 0);
  assert.equal(game.eventTotalDuration, 0);
  assert.ok(milestones.some((line) => line.startsWith('EVENT CLEAR //')));

  game.nextEventTimer = 3;
  assert.equal(game.triggerSurpriseEvent('overdrive'), 'overdrive');
  game.startRun();
  assert.equal(game.activeEvent, null, 'restart clears active event');
  assert.equal(game.eventTimer, 0);
  assert.equal(game.eventTotalDuration, 0);
  assert.equal(game.eventBannerTimer, 0);
  assert.equal(game.nextEventTimer, SURPRISE_EVENT_FIRST_DELAY);

  game.triggerSurpriseEvent('combo_frenzy');
  game.goToTitle();
  assert.equal(game.activeEvent, null, 'returning to title clears active event');
  assert.equal(game.eventTimer, 0);
  assert.equal(game.eventTotalDuration, 0);
  assert.equal(game.eventBannerTimer, 0);
  assert.equal(game.nextEventTimer, SURPRISE_EVENT_FIRST_DELAY);

  game.startRun();
  assert.equal(game.triggerSurpriseEvent('aegis_surge'), 'aegis_surge');
  const collision: Hazard = {
    id: 999999,
    kind: 'spike',
    x: game.player.x,
    y: WORLD.GROUND_Y - 40,
    w: 40,
    h: 40,
    baseY: WORLD.GROUND_Y - 40,
    bobAmp: 0,
    bobPhase: 0,
  };
  game.orbs = [];
  game.hazards = [collision];
  game.update(1 / 60);
  assert.equal(game.state, 'GAME_OVER');
  assert.equal(game.activeEvent, null, 'game over clears active event');
  assert.equal(game.eventTimer, 0);
  assert.equal(game.eventTotalDuration, 0);
  assert.equal(game.eventBannerTimer, 0);
  assert.equal(game.nextEventTimer, SURPRISE_EVENT_FIRST_DELAY);
});

test('event effects: orb rush, overdrive, aegis surge, combo frenzy and non-stacking contract', () => {
  const orbRush = makePlayingGame();
  assert.equal(orbRush.triggerSurpriseEvent('orb_rush'), 'orb_rush');
  orbRush.collectOrbReward(100, 100);
  assert.equal(orbRush.runEnergy, 2);
  assert.equal(orbRush.bonusScore, 30);
  assert.equal(orbRush.comboCount, 1);
  assert.equal(orbRush.comboMultiplier, 1);
  assert.equal(orbRush.shieldCharge, 1);

  const aegis = makePlayingGame();
  aegis.triggerSurpriseEvent('aegis_surge');
  for (let i = 0; i < 4; i += 1) aegis.collectOrbReward(100, 100);
  assert.equal(aegis.runEnergy, 4);
  assert.equal(aegis.shieldCharge, 8);
  assert.equal(aegis.shieldActive, false);
  assert.equal(aegis.bonusScore, 75, 'x15 + x15 + x15 + x30 on the fourth combo');
  aegis.collectOrbReward(100, 100);
  assert.equal(aegis.shieldCharge, 0, '10th charge triggers the standard 10-cost shield exactly');
  assert.equal(aegis.shieldActive, true);
  assert.equal(aegis.shieldTimer, aegis.getSkinPerks().shieldDuration);
  assert.equal(aegis.bonusScore, 205, 'four orbs (15+15+15+30) + fifth x30 + 100 shield bonus');

  const frenzy = makePlayingGame();
  frenzy.triggerSurpriseEvent('combo_frenzy');
  frenzy.collectOrbReward(100, 100);
  assert.equal(frenzy.comboCount, 2);
  assert.equal(frenzy.comboMultiplier, 1);
  assert.equal(frenzy.bonusScore, 15);
  frenzy.collectOrbReward(100, 100);
  assert.equal(frenzy.comboCount, 4);
  assert.equal(frenzy.comboMultiplier, 2);
  assert.equal(frenzy.comboTimer, frenzy.getSkinPerks().comboWindow);
  assert.equal(frenzy.bonusScore, 45);
  assert.equal(frenzy.runEnergy, 2);
  assert.equal(frenzy.shieldCharge, 2);

  const base = makePlayingGame();
  const boosted = makePlayingGame();
  boosted.triggerSurpriseEvent('overdrive');
  for (let i = 0; i < 20; i += 1) {
    base.hazards = [];
    base.orbs = [];
    base.update(0.05);
    boosted.hazards = [];
    boosted.orbs = [];
    boosted.update(0.05);
  }
  assert.ok(base.distanceScore > 0);
  assert.ok(
    Math.abs(boosted.distanceScore - base.distanceScore * 2) < 1e-9,
    `overdrive distance ${boosted.distanceScore} should be 2x ${base.distanceScore}`,
  );
  assert.equal(boosted.speed, base.speed, 'overdrive never changes physics speed');
  assert.equal(boosted.runEnergy, base.runEnergy);
  assert.equal(boosted.bonusScore, base.bonusScore);

  const single = makePlayingGame();
  single.triggerSurpriseEvent('orb_rush');
  assert.equal(single.triggerSurpriseEvent('overdrive'), 'overdrive');
  assert.equal(single.activeEvent, 'overdrive');
  single.collectOrbReward(100, 100);
  assert.equal(single.runEnergy, 1, 'previous event bonus is replaced, not stacked');
  assert.equal(single.bonusScore, 15);
  assert.equal(single.shieldCharge, 1);
});

test('legacy save compatibility: event state stays runtime-only and old saves load unchanged', () => {
  const store = storage();
  store.clear();
  const skinnedLegacy: SaveData = {
    bestScore: 420,
    totalEnergy: 55,
    muted: true,
    unlockedSkins: ['default', 'volt'],
    equippedSkin: 'volt',
    seenTutorial: true,
    clearedStoryLevels: [],
    campaignCompleted: false,
    storyEnding: null,
    seenPrologue: false,
    storyChoices: {},
    pendingStoryBuff: null,
    clearedRiftLevels: [],
    riftCompleted: false,
    reducedMotion: false,
    achievements: {
      totalShifts: 0,
      totalFlips: 0,
      invertedMeters: 0,
      bestPerfectShiftStreak: 0,
      noHitRiftLevels: [],
      unlocked: [],
    },
  };
  store.setItem('neon_stride_save_v1', JSON.stringify(skinnedLegacy));
  const loadedSkinned = loadSaveData();
  assert.deepEqual(loadedSkinned, skinnedLegacy);
  assert.equal('activeEvent' in loadedSkinned, false);

  store.setItem(
    'neon_stride_save_v1',
    JSON.stringify({ bestScore: 120, totalEnergy: 33, muted: false }),
  );
  const preSkinLegacy = loadSaveData();
  assert.equal(preSkinLegacy.bestScore, 120);
  assert.equal(preSkinLegacy.totalEnergy, 33);
  assert.equal(preSkinLegacy.seenTutorial, true);
  assert.deepEqual(preSkinLegacy.unlockedSkins, ['default']);
  assert.equal(preSkinLegacy.equippedSkin, 'default');
  assert.deepEqual(preSkinLegacy.clearedStoryLevels, []);
  assert.equal(preSkinLegacy.campaignCompleted, false);
  assert.equal(preSkinLegacy.storyEnding, null);
  assert.equal(preSkinLegacy.seenPrologue, false);
  assert.deepEqual(preSkinLegacy.storyChoices, {});
  assert.equal(preSkinLegacy.pendingStoryBuff, null);
  assert.deepEqual(preSkinLegacy.clearedRiftLevels, []);
  assert.equal(preSkinLegacy.riftCompleted, false);
  assert.equal(preSkinLegacy.reducedMotion, false);
  assert.deepEqual(preSkinLegacy.achievements.unlocked, []);

  store.setItem('neon_stride_save_v1', '{not valid json');
  assert.deepEqual(loadSaveData(), {
    bestScore: 0,
    totalEnergy: 0,
    muted: false,
    unlockedSkins: ['default'],
    equippedSkin: 'default',
    seenTutorial: false,
    clearedStoryLevels: [],
    campaignCompleted: false,
    storyEnding: null,
    seenPrologue: false,
    storyChoices: {},
    pendingStoryBuff: null,
    clearedRiftLevels: [],
    riftCompleted: false,
    reducedMotion: false,
    achievements: {
      totalShifts: 0,
      totalFlips: 0,
      invertedMeters: 0,
      bestPerfectShiftStreak: 0,
      noHitRiftLevels: [],
      unlocked: [],
    },
  });
  store.clear();
});

test('pendulum collision: standing always hits and sliding always clears across 20/30/60/120 FPS', () => {
  const FPS_LIST = [20, 30, 60, 120] as const;
  const PHASES = [0, Math.PI / 2, Math.PI, (3 * Math.PI) / 2] as const;

  for (const fps of FPS_LIST) {
    const dt = 1 / fps;
    for (const phase of PHASES) {
      const gen = new ChunkGenerator();
      const template = gen.buildNamedPattern('tesla_torrent', 0, THEMES[1].speed, 1, () => 0.5);
      const sourcePendulum = template.hazards.find((h) => h.kind === 'pendulum');
      assert.ok(sourcePendulum, 'tesla_torrent must contain a pendulum');

      // 1. Standing run must collide with the pendulum regardless of bob phase and FPS
      const standGame = makePlayingGame();
      standGame.speed = THEMES[1].speed;
      standGame.platforms = [
        { id: 10, x: -4000, y: WORLD.GROUND_Y, w: 40000, h: WORLD.GROUND_THICKNESS, oneWay: false, tier: 0 },
      ];
      standGame.hazards = [
        {
          ...sourcePendulum,
          id: 9101,
          x: WORLD.PLAYER_X + 120,
          bobPhase: phase,
        },
      ];
      standGame.orbs = [];
      for (let step = 0; step < Math.ceil(1.2 * fps) && standGame.state === 'PLAYING'; step += 1) {
        standGame.update(dt);
      }
      assert.equal(
        standGame.state,
        'GAME_OVER',
        `standing should hit pendulum at ${fps}fps (phase=${phase.toFixed(2)})`,
      );

      // 2. Holding slide must cleanly pass underneath the pendulum at every phase and FPS
      const slideGame = makePlayingGame();
      slideGame.speed = THEMES[1].speed;
      slideGame.platforms = [
        { id: 10, x: -4000, y: WORLD.GROUND_Y, w: 40000, h: WORLD.GROUND_THICKNESS, oneWay: false, tier: 0 },
      ];
      slideGame.hazards = [
        {
          ...sourcePendulum,
          id: 9102,
          x: WORLD.PLAYER_X + 120,
          bobPhase: phase,
        },
      ];
      slideGame.orbs = [];
      slideGame.onDownPress('keyboard');
      for (let step = 0; step < Math.ceil(1.2 * fps); step += 1) {
        slideGame.hazards = slideGame.hazards.filter((h) => h.id === 9102);
        slideGame.update(dt);
      }
      assert.equal(
        slideGame.state,
        'PLAYING',
        `sliding should clear pendulum at ${fps}fps (phase=${phase.toFixed(2)})`,
      );
      assert.equal(
        slideGame.hazards.some((h) => h.id === 9102),
        false,
        'pendulum should be passed and culled',
      );
    }
  }
});

test('reactor_bypass: natural step-off from raised rail collects both drop guide orbs across 20/30/60/120 FPS', () => {
  const FPS_LIST = [20, 30, 60, 120] as const;

  for (const tierIndex of [2, 3] as const) {
    const speed = THEMES[tierIndex].speed;
    for (const fps of FPS_LIST) {
      const dt = 1 / fps;
      const gen = new ChunkGenerator();
      const chunk = gen.buildNamedPattern('reactor_bypass', 0, speed, tierIndex, () => 0.5);
      const rail = chunk.platforms.find((p) => p.oneWay);
      assert.ok(rail, `reactor_bypass tier ${tierIndex} must include a raised rail`);

      const railEndX = rail.x + rail.w;
      const dropOrbs = chunk.orbs.filter((o) => o.x > railEndX && o.y < WORLD.GROUND_Y - 24);
      assert.equal(dropOrbs.length, 2, `reactor_bypass tier ${tierIndex} must have 2 drop guide orbs`);
      const dropIds = new Set(dropOrbs.map((o) => o.id));

      // Place default-skin runner (zero magnet) on the rail shortly before railEndX and let gravity drop naturally
      const shiftX = WORLD.PLAYER_X - (railEndX - 60);
      const game = makePlayingGame();
      game.save = { ...game.save, equippedSkin: 'default', unlockedSkins: ['default'] };
      game.themeIndex = tierIndex;
      game.speed = speed;
      game.platforms = chunk.platforms.map((p) => ({ ...p, x: p.x + shiftX }));
      game.hazards = [];
      game.orbs = chunk.orbs.map((o) => ({ ...o, x: o.x + shiftX, collected: false }));
      game.player.x = WORLD.PLAYER_X;
      game.player.y = WORLD.TIER1_Y;
      game.player.vy = 0;
      game.player.grounded = true;
      game.player.standingPlatformId = rail.id;
      game.player.standingOneWay = true;

      const dropRefs = game.orbs.filter((o) => dropIds.has(o.id));
      assert.equal(dropRefs.length, 2);

      for (let step = 0; step < Math.ceil(0.8 * fps); step += 1) {
        game.update(dt);
      }

      const collectedDrops = dropRefs.filter((o) => o.collected).length;
      assert.equal(
        collectedDrops,
        2,
        `natural step-off should collect both drop orbs at tier=${tierIndex} speed=${speed} fps=${fps}, got ${collectedDrops}`,
      );
    }
  }
});
