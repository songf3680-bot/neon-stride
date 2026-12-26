import assert from 'node:assert/strict';
import test from 'node:test';
import {
  CutscenePlayer,
  getAllAuthoredCutscenes,
  getLevelClearCutscene,
  getPrologueCutscene,
} from '../src/cutscene.ts';
import { NeonRunnerGame } from '../src/game.ts';
import { createRagdollFromPlayer, updateRagdoll } from '../src/ragdoll.ts';
import { WORLD, type Platform } from '../src/types.ts';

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
    },
  };
  (globalThis as unknown as { window: unknown }).window = mockWindow;
}

function createTestGame(): NeonRunnerGame {
  setupMockWindow();
  return new NeonRunnerGame({
    onStateChange: () => {},
    onHudUpdate: () => {},
    onMilestone: () => {},
    onSaveChange: () => {},
  });
}

test('CutscenePlayer handles typewriter, choices, reply splicing, and skip cleanly', () => {
  const events: string[] = [];
  let chosenBuff: string | undefined;
  const player = new CutscenePlayer({
    onComplete: (id, skipped) => events.push(`done:${id}:${skipped}`),
    onChoice: (ev) => {
      events.push(`choice:${ev.choiceId}:${ev.alignment}`);
      chosenBuff = ev.buff;
    },
  });

  const scene = getLevelClearCutscene(1);
  player.start(scene);
  assert.equal(player.isActive(), true);
  assert.equal(player.isTyping(), true);

  // First advance finishes typewriter without leaving beat 0
  player.advance();
  assert.equal(player.isTyping(), false);
  assert.equal(player.getProgress().current, 1);

  // Advance to the choice beat (beat 2)
  player.advance();
  player.advance();
  player.advance();
  player.advance();
  assert.equal(player.isWaitingForChoice(), true);

  // Advance while waiting for choice must not skip past the choice
  const beforeIdx = player.getProgress().current;
  player.advance();
  assert.equal(player.getProgress().current, beforeIdx);

  // Pick option 0 -> splices reply beats and fires onChoice with buff
  assert.equal(player.choose(0), true);
  assert.equal(chosenBuff, 'start_shield');
  assert.ok(events.includes('choice:ch1_keep_memory:humanity'));

  // Skip finishes cleanly
  player.skip();
  assert.equal(player.isActive(), false);
  assert.ok(events.includes('done:level_1_clear:true'));
});

test('data/cutscenes.json provides all 13 authored scenes conforming strictly to SPEC §11', () => {
  const scenes = getAllAuthoredCutscenes();
  const validBackdrops = new Set(['real_office', 'black_hole', 'cyber_terminal', 'b2_cryo', 'root_core']);
  const validProps = new Set(['none', 'work_badge', 'hologram_terminal', 'audio_core', 'cryo_pod', 'root_throne', 'black_hole']);
  const validActors = new Set(['protagonist_human', 'protagonist_cyber', 'architect', 'subject00', 'subject02']);
  const validPoses = new Set(['idle', 'walk_in', 'talk', 'shock', 'confront', 'fall', 'kneel', 'vanish']);
  const validSpeakers = new Set(['ARCHITECT', 'SUBJECT-01', 'SUBJECT-00', 'SUBJECT-02', 'SYSTEM', 'NARRATOR']);
  const validEffects = new Set(['none', 'glitch', 'shake', 'flash', 'vortex_pull', 'alarm']);
  const validBuffs = new Set(['start_shield', 'magnet_boost', 'charge_boost']);

  const expectedIds = ['prologue', ...Array.from({ length: 12 }, (_, i) => `level_${i + 1}_clear`)];
  const choiceSceneIds = new Set<string>();
  const seenChoiceIds = new Set<string>();

  const validateBeat = (sceneId: string, beat: ReturnType<typeof getPrologueCutscene>['beats'][number]) => {
    if (beat.backdrop) assert.ok(validBackdrops.has(beat.backdrop), `${sceneId}: bad backdrop ${beat.backdrop}`);
    if (beat.prop) assert.ok(validProps.has(beat.prop), `${sceneId}: bad prop ${beat.prop}`);
    if (beat.leftActor) assert.ok(validActors.has(beat.leftActor), `${sceneId}: bad leftActor ${beat.leftActor}`);
    if (beat.rightActor) assert.ok(validActors.has(beat.rightActor), `${sceneId}: bad rightActor ${beat.rightActor}`);
    if (beat.leftPose) assert.ok(validPoses.has(beat.leftPose), `${sceneId}: bad leftPose ${beat.leftPose}`);
    if (beat.rightPose) assert.ok(validPoses.has(beat.rightPose), `${sceneId}: bad rightPose ${beat.rightPose}`);
    assert.ok(validSpeakers.has(beat.speaker), `${sceneId}: bad speaker ${beat.speaker}`);
    if (beat.effect) assert.ok(validEffects.has(beat.effect), `${sceneId}: bad effect ${beat.effect}`);
    assert.ok(beat.text.trim().length > 0 && beat.text.length <= 60, `${sceneId}: text length out of range (${beat.text.length})`);
  };

  for (const key of expectedIds) {
    const scene = scenes[key];
    assert.ok(scene, `Missing authored scene ${key}`);
    assert.equal(scene.id, key);
    assert.ok(scene.beats.length >= 3, `Scene ${key} should have at least 3 beats`);
    for (const beat of scene.beats) {
      validateBeat(key, beat);
      if (beat.choices) {
        choiceSceneIds.add(key);
        assert.equal(beat.choices.length, 2, `${key}: choices must have exactly 2 options`);
        for (const opt of beat.choices) {
          assert.ok(!seenChoiceIds.has(opt.id), `Duplicate choice id ${opt.id}`);
          seenChoiceIds.add(opt.id);
          assert.ok(opt.alignment === 'humanity' || opt.alignment === 'vengeance');
          if (opt.buff) assert.ok(validBuffs.has(opt.buff), `${key}: bad buff ${opt.buff}`);
          assert.ok(opt.reply.length >= 1, `${key}: choice ${opt.id} must have reply beats`);
          for (const rb of opt.reply) validateBeat(key, rb);
        }
      }
    }
  }

  assert.equal(getPrologueCutscene().beats.some((b) => b.backdrop === 'real_office'), true);
  assert.equal(getPrologueCutscene().beats.some((b) => b.backdrop === 'black_hole'), true);
  assert.ok(choiceSceneIds.size >= 9, `Expected >= 9 interactive choice scenes, got ${choiceSceneIds.size}`);
});

test('Story choice lightweight buff applies once on next story run and never alters endless mode', () => {
  const game = createTestGame();
  game.recordStoryChoice('ch1_keep_memory', 'humanity', 'start_shield');
  assert.equal(game.save.pendingStoryBuff, 'start_shield');
  assert.equal(game.save.storyChoices.ch1_keep_memory, 'humanity');

  // Endless run must not consume or receive story buff
  game.startRun();
  assert.equal(game.activeStoryBuff, null);
  assert.equal(game.save.pendingStoryBuff, 'start_shield');
  assert.equal(game.shieldTimer, 0);

  // Story run consumes pendingStoryBuff and grants 8s start shield
  game.startStoryLevel(1);
  assert.equal(game.activeStoryBuff, 'start_shield');
  assert.equal(game.save.pendingStoryBuff, null);
  assert.equal(game.shieldTimer, 8);
});

test('Ragdoll spawns on hazard impact, stays finite across 20/30/60/120 FPS, and clears on restart', () => {
  const ground: Platform[] = [
    { id: 1, x: -200, y: WORLD.GROUND_Y, w: 2000, h: WORLD.GROUND_THICKNESS, oneWay: false, tier: 0 },
  ];

  for (const fps of [20, 30, 60, 120]) {
    const dt = 1 / fps;
    const rag = createRagdollFromPlayer(
      { x: WORLD.PLAYER_X, y: WORLD.GROUND_Y - WORLD.PLAYER_STAND_H, w: WORLD.PLAYER_STAND_W, h: WORLD.PLAYER_STAND_H },
      false,
      430,
      { id: 9, kind: 'barrier', x: WORLD.PLAYER_X + 12, y: WORLD.GROUND_Y - 38, w: 26, h: 38, baseY: WORLD.GROUND_Y - 38, bobAmp: 0, bobPhase: 0 },
    );
    for (let i = 0; i < fps * 2; i += 1) {
      updateRagdoll(rag, dt, ground);
    }
    for (const n of rag.nodes) {
      assert.ok(Number.isFinite(n.x) && Number.isFinite(n.y), `Non-finite ragdoll node at ${fps} FPS`);
      assert.ok(n.y <= WORLD.GROUND_Y + 2, `Ragdoll node fell through solid ground at ${fps} FPS: y=${n.y}`);
    }
  }

  // Integration check with NeonRunnerGame crash -> ragdoll created -> restart clears it
  const game = createTestGame();
  game.startRun();
  game.hazards = [
    {
      id: 99,
      kind: 'barrier',
      x: WORLD.PLAYER_X + 4,
      y: WORLD.GROUND_Y - 40,
      w: 28,
      h: 40,
      baseY: WORLD.GROUND_Y - 40,
      bobAmp: 0,
      bobPhase: 0,
    },
  ];
  game.update(1 / 60);
  assert.equal(game.state, 'GAME_OVER');
  assert.ok(game.ragdoll !== null);

  game.startRun();
  assert.equal(game.ragdoll, null);
});
