import assert from 'node:assert/strict';
import test from 'node:test';
import { NeonRunnerGame } from '../src/game.ts';
import { PHYSICS, WORLD } from '../src/types.ts';

// QA（验收阶段）回归用例：只写复现，不改 src/。
// 这些用例描述 SPEC 期望行为；失败即代表对应缺陷仍存在。

if (typeof globalThis.window === 'undefined') {
  const store = new Map<string, string>();
  const noop = () => {};
  (globalThis as unknown as { window: unknown }).window = {
    localStorage: {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => {
        store.set(k, v);
      },
    },
    addEventListener: noop,
    removeEventListener: noop,
  };
}

if (typeof globalThis.document === 'undefined') {
  (globalThis as unknown as { document: unknown }).document = {
    hidden: false,
    addEventListener: () => {},
    removeEventListener: () => {},
  };
}

type Game = InstanceType<typeof NeonRunnerGame>;

function makeGame(): Game {
  return new NeonRunnerGame({
    onStateChange: () => {},
    onHudUpdate: () => {},
    onMilestone: () => {},
    onSaveChange: () => {},
  });
}

// BUG T1 — src/game.ts:517-551 / 959-964
// 触屏从单向浮轨“下滑后按住”穿层落地时，应为触屏滑铲最短 0.42s；
// 现状：穿层分支没有记录 landSlideSource，落地兜底成 'keyboard'，只剩 0.34s。
test('QA BUG T1: touch drop-through keeps the 0.42s mobile minimum slide after landing', () => {
  const game = makeGame();
  game.startRun();
  game.hazards = [];
  game.orbs = [];
  game.platforms = [
    { id: 10, x: -4000, y: WORLD.TIER1_Y, w: 40000, h: 10, oneWay: true, tier: 1 },
    { id: 11, x: -4000, y: WORLD.GROUND_Y, w: 40000, h: 40, oneWay: false, tier: 0 },
  ];
  game.player.x = 156;
  game.player.y = WORLD.TIER1_Y;
  game.player.vy = 0;
  game.player.grounded = true;
  game.player.standingPlatformId = 10;
  game.player.standingOneWay = true;
  game.player.sliding = false;
  game.player.slideTimer = 0;
  game.player.landSlideBuffered = false;

  // 模拟手机：下滑后按住不放，从一层浮轨穿层落到实心地面。
  game.onDownPress('touch');

  let landed = false;
  for (let i = 0; i < 120; i++) {
    game.update(1 / 60);
    if (game.player.grounded) {
      landed = true;
      break;
    }
  }

  assert.equal(landed, true, '玩家应在一秒内穿层落到地面');
  assert.equal(game.player.standingPlatformId, 11, '落地平台应为实心地面');
  assert.equal(game.player.sliding, true, '按住下滑落地应进入滑铲');
  assert.equal(
    game.player.landSlideSource,
    'touch',
    '触屏穿层后落地应沿用 touch 来源，而不是兜底 keyboard',
  );
  assert.equal(
    game.player.slideTimer,
    PHYSICS.MOBILE_SLIDE_DURATION,
    '按住下滑落地后的滑铲计时不应短于触屏最短时长',
  );
});
