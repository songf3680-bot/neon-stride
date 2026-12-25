import assert from 'node:assert/strict';
import test from 'node:test';
import { NeonRunnerGame } from '../src/game.ts';
import { PHYSICS, THEMES, WORLD } from '../src/types.ts';

// 说明：本文件由 DeepSeek Harness 维护，仅从 src/ 导入做黑盒行为验证，不改动 src/。
// 覆盖 SPEC §3 宽容与反馈机制、§4 物理常量与 §5 暂停冻结等此前缺失的回归点。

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

function ground(id = 10, x = -4000, w = 40000) {
  return {
    id,
    x,
    y: WORLD.GROUND_Y,
    w,
    h: WORLD.GROUND_THICKNESS,
    oneWay: false,
    tier: 0,
  };
}

/** 开始一局并把场景替换为一块无危险的长地面，便于逐帧断言。 */
function startFlat(game: Game): void {
  game.startRun();
  game.hazards = [];
  game.orbs = [];
  game.platforms = [ground()];
  game.player.grounded = true;
  game.player.standingPlatformId = 10;
  game.player.standingOneWay = false;
  game.player.y = WORLD.GROUND_Y;
  game.player.vy = 0;
  game.player.sliding = false;
  game.player.slideTimer = 0;
}

test('spec contract: PHYSICS / WORLD / THEMES values stay locked to SPEC §3–§5', () => {
  assert.deepEqual(
    {
      gravity: PHYSICS.GRAVITY,
      jumpVelocity: PHYSICS.JUMP_VELOCITY,
      jumpCut: PHYSICS.JUMP_CUT_MULTIPLIER,
      fastFall: PHYSICS.FAST_FALL_VELOCITY,
      dropThrough: PHYSICS.DROP_THROUGH_VELOCITY,
      coyote: PHYSICS.COYOTE_TIME,
      jumpBuffer: PHYSICS.JUMP_BUFFER_TIME,
      mantle: PHYSICS.LEDGE_MANTLE_TOLERANCE,
      hitstop: PHYSICS.HITSTOP_DURATION,
      shake: PHYSICS.SHAKE_DURATION,
      restartCooldown: PHYSICS.RESTART_COOLDOWN,
      mobileSlide: PHYSICS.MOBILE_SLIDE_DURATION,
      keyboardSlide: PHYSICS.KEYBOARD_MIN_SLIDE_DURATION,
    },
    {
      gravity: 2500,
      jumpVelocity: -785,
      jumpCut: 2.6,
      fastFall: 960,
      dropThrough: 430,
      coyote: 0.1,
      jumpBuffer: 0.12,
      mantle: 18,
      hitstop: 0.065,
      shake: 0.28,
      restartCooldown: 0.35,
      mobileSlide: 0.42,
      keyboardSlide: 0.34,
    },
  );
  assert.deepEqual(
    {
      ground: WORLD.GROUND_Y,
      tier1: WORLD.TIER1_Y,
      tier2: WORLD.TIER2_Y,
      hitboxShrink: WORLD.HITBOX_SHRINK,
    },
    { ground: 368, tier1: 286, tier2: 204, hitboxShrink: 0.18 },
  );
  assert.deepEqual(
    THEMES.map((t) => [t.tag, t.name, t.minScore, t.speed, t.bgmBpm, t.paceFactor]),
    [
      ['LV.1', 'CYAN SECTOR', 0, 365, 112, 1.0],
      ['LV.2', 'VIOLET SURGE', 800, 430, 120, 0.93],
      ['LV.3', 'SOLAR OVERDRIVE', 1800, 500, 128, 0.87],
      ['LV.4', 'CRIMSON APEX', 3000, 575, 136, 0.82],
    ],
  );
  assert.equal(PHYSICS.DISTANCE_SCORE_RATE, 0.04);
  assert.equal(PHYSICS.ORB_SCORE_BONUS, 15);
  assert.deepEqual(
    [
      PHYSICS.SHIELD_CHARGE_COST,
      PHYSICS.SHIELD_DURATION,
      PHYSICS.SHIELD_WARN_TIME,
      PHYSICS.SHIELD_BONUS_SCORE,
      PHYSICS.OVERCHARGE_BONUS_SCORE,
      PHYSICS.SHIELD_INVULN_DURATION,
      PHYSICS.COMBO_WINDOW,
      PHYSICS.MAX_COMBO_MULTIPLIER,
    ],
    [10, 12, 2.5, 100, 200, 0.95, 2.6, 4],
  );
});

test('forgiveness(coyote): jump fires inside COYOTE_TIME after leaving a ledge, not after it expires', () => {
  // 正例：走出平台边缘后一帧内按跳，土狼时间应放行。
  {
    const game = makeGame();
    startFlat(game);
    // 平台右缘仅在初始帧托住左脚，一帧滚动后即悬空。
    game.platforms = [ground(10, -4000, 4000 + 166)];
    game.update(0.02);
    assert.equal(game.player.grounded, false, '应已离开平台边缘');
    assert.ok(game.player.coyoteTimer > 0 && game.player.coyoteTimer <= PHYSICS.COYOTE_TIME);
    assert.equal(game.state, 'PLAYING');

    game.onJumpPress('keyboard');
    assert.equal(game.player.vy, PHYSICS.JUMP_VELOCITY, '土狼时间内按跳必须起跳');
    assert.equal(game.player.grounded, false);
    game.onJumpRelease('user');
  }

  // 反例：等到土狼时间耗尽再按跳，不应起跳。
  {
    const game = makeGame();
    startFlat(game);
    game.platforms = [ground(10, -4000, 4000 + 166)];
    game.update(0.02);
    assert.equal(game.player.grounded, false);
    for (let i = 0; i < 6; i++) game.update(0.02);
    assert.equal(game.player.coyoteTimer, 0, '0.1s 后土狼时间应归零');
    assert.equal(game.player.grounded, false);
    const vyBefore = game.player.vy;
    assert.ok(vyBefore > 0, '玩家应处于下落状态');

    game.onJumpPress('keyboard');
    assert.equal(game.player.vy, vyBefore, '土狼时间耗尽后按跳不得起跳');
    assert.equal(game.player.grounded, false);
    assert.ok(game.player.jumpBufferTimer > 0, '按键应仍进入跳跃预输入缓冲');
  }
});

test('forgiveness(jump buffer): a jump pressed shortly before landing fires on touchdown, an early press expires', () => {
  // 正例：落地前 0.12s 内按跳 → 落地瞬间立即起跳。
  {
    const game = makeGame();
    startFlat(game);
    game.player.grounded = false;
    game.player.standingPlatformId = null;
    game.player.coyoteTimer = 0;
    game.player.y = WORLD.GROUND_Y - 6;
    game.player.vy = 300;

    game.update(0.01);
    assert.equal(game.player.grounded, false, '第一帧尚未触地');
    assert.ok(game.player.y < WORLD.GROUND_Y);

    game.onJumpPress('keyboard');
    assert.equal(game.player.jumpBufferTimer, PHYSICS.JUMP_BUFFER_TIME);
    assert.equal(game.player.vy, 325, '缓冲期间尚未触地，不应立刻起跳');

    game.update(0.01);
    assert.equal(game.player.grounded, false);
    assert.equal(game.player.vy, PHYSICS.JUMP_VELOCITY, '落地帧必须消费预输入并起跳');
    assert.equal(game.player.jumpBufferTimer, 0);
    game.onJumpRelease('user');
  }

  // 反例：提前 0.2s+ 按跳 → 缓冲在落地前过期，落地后保持站立。
  {
    const game = makeGame();
    startFlat(game);
    game.player.grounded = false;
    game.player.standingPlatformId = null;
    game.player.coyoteTimer = 0;
    game.player.y = WORLD.GROUND_Y - 60;
    game.player.vy = 0;

    game.onJumpPress('keyboard');
    assert.equal(game.player.jumpBufferTimer, PHYSICS.JUMP_BUFFER_TIME);
    for (let i = 0; i < 40; i++) game.update(0.01);

    assert.equal(game.player.grounded, true, '缓冲过期后落地应保持站立');
    assert.equal(game.player.vy, 0);
    assert.equal(game.player.y, WORLD.GROUND_Y);
    assert.equal(game.player.jumpBufferTimer, 0);
  }
});

test('forgiveness(ledge mantle): solid lip within LEDGE_MANTLE_TOLERANCE catches the fall; deeper or one-way lips do not', () => {
  const makeLip = (oneWay: boolean) => ({
    id: 50,
    x: 170,
    y: WORLD.GROUND_Y,
    w: 3000,
    h: WORLD.GROUND_THICKNESS,
    oneWay,
    tier: 0,
  });

  // 正例：实心平台顶面下 10px（≤18px）且脚掌右缘距左唇 ≤30px → 蹬边吸附。
  {
    const game = makeGame();
    startFlat(game);
    game.platforms = [makeLip(false)];
    game.player.grounded = false;
    game.player.standingPlatformId = null;
    game.player.coyoteTimer = 0;
    game.player.y = WORLD.GROUND_Y + 10;
    game.player.vy = 200;

    game.update(0.01);
    assert.equal(game.player.grounded, true, '实心唇边 10px 应触发蹬边上台');
    assert.equal(game.player.y, WORLD.GROUND_Y);
    assert.equal(game.player.vy, 0);
    assert.equal(game.player.standingPlatformId, 50);
  }

  // 反例：低于顶面 19px（>18px）→ 不吸附。
  {
    const game = makeGame();
    startFlat(game);
    game.platforms = [makeLip(false)];
    game.player.grounded = false;
    game.player.standingPlatformId = null;
    game.player.coyoteTimer = 0;
    game.player.y = WORLD.GROUND_Y + 19;
    game.player.vy = 200;

    game.update(0.01);
    assert.equal(game.player.grounded, false, '超过 18px 容差不得吸附');
    assert.ok(game.player.y > WORLD.GROUND_Y);
  }

  // 反例：单向浮轨不提供蹬边吸附。
  {
    const game = makeGame();
    startFlat(game);
    game.platforms = [makeLip(true)];
    game.player.grounded = false;
    game.player.standingPlatformId = null;
    game.player.coyoteTimer = 0;
    game.player.y = WORLD.GROUND_Y + 10;
    game.player.vy = 200;

    game.update(0.01);
    assert.equal(game.player.grounded, false, '单向平台不应触发实心蹬边吸附');
  }
});

test('fast fall: pressing down mid-air clamps fall speed to FAST_FALL_VELOCITY and buffers a landing slide', () => {
  const game = makeGame();
  startFlat(game);
  game.player.grounded = false;
  game.player.standingPlatformId = null;
  game.player.coyoteTimer = 0;
  game.player.y = 250;
  game.player.vy = -300;

  game.onDownPress('touch');
  assert.equal(game.player.vy, PHYSICS.FAST_FALL_VELOCITY, '空中按下应立刻进入高速下坠');
  assert.equal(game.player.grounded, false);
  assert.equal(game.player.landSlideBuffered, true, '空中按下应缓冲落地滑铲');
  assert.equal(game.player.downHeld, true);

  game.onDownRelease('user');
  assert.equal(game.player.downHeld, false);
  assert.equal(game.player.landSlideBuffered, false);

  // 已经比 FAST_FALL_VELOCITY 更快时不得反向减速。
  game.player.vy = PHYSICS.FAST_FALL_VELOCITY + 100;
  game.onDownPress('touch');
  assert.equal(game.player.vy, PHYSICS.FAST_FALL_VELOCITY + 100);
  game.onDownRelease('user');
});

test('jump cut: releasing keyboard jump early cuts the arc, holding or touch jumping keeps full height', () => {
  const DT = 1 / 120;

  function apexY(source: 'keyboard' | 'touch', releaseAfter: number): number {
    const game = makeGame();
    startFlat(game);
    game.onJumpPress(source);
    let apex = game.player.y;
    let t = 0;
    for (let i = 0; i < 60; i++) {
      if (t >= releaseAfter) game.onJumpRelease('user');
      game.update(DT);
      t += DT;
      apex = Math.min(apex, game.player.y);
    }
    return apex;
  }

  const full = apexY('keyboard', 10); // 全程按住
  const short = apexY('keyboard', 0); // 立刻松键
  const touch = apexY('touch', 0); // 触屏无长短按截断

  assert.ok(short > full + 40, `短按应明显低于长按：short=${short.toFixed(2)} full=${full.toFixed(2)}`);
  assert.ok(Math.abs(touch - full) < 0.5, `触屏起跳应保持完整高度：touch=${touch.toFixed(2)} full=${full.toFixed(2)}`);
  // 半隐式欧拉在 120Hz 下比连续解析解低约 |v|·dt/2 ≈ 3.3px，留 5px 容差。
  const analyticApex = WORLD.GROUND_Y - (PHYSICS.JUMP_VELOCITY * PHYSICS.JUMP_VELOCITY) / (2 * PHYSICS.GRAVITY);
  assert.ok(Math.abs(full - analyticApex) < 5, `full=${full.toFixed(2)} analytic=${analyticApex.toFixed(2)}`);
});

test('slide duration: min hold after quick release is 0.34s for keyboard and 0.42s for touch', () => {
  for (const [source, ticks] of [
    ['keyboard', 6],
    ['touch', 8],
  ] as const) {
    const game = makeGame();
    startFlat(game);
    game.onDownPress(source);
    assert.equal(game.player.sliding, true);
    game.onDownRelease('user');

    for (let i = 0; i < ticks; i++) {
      game.update(0.05);
      assert.equal(game.player.sliding, true, `${source} 在第 ${i + 1} 帧(0.05s/帧)仍应处于最短滑铲时长内`);
    }
    game.update(0.05);
    assert.equal(game.player.sliding, false, `${source} 超过最短滑铲时长后应自动结束`);
    assert.equal(game.player.grounded, true);
  }
});

test('pause freeze: shield timer, elapsedTime, runTime and player physics stay frozen while PAUSED', () => {
  const game = makeGame();
  startFlat(game);
  for (let i = 0; i < PHYSICS.SHIELD_CHARGE_COST; i++) game.collectOrbReward(200, 300);
  assert.equal(game.shieldActive, true);
  assert.equal(game.shieldTimer, PHYSICS.SHIELD_DURATION);

  for (let i = 0; i < 5; i++) {
    game.hazards = [];
    game.orbs = [];
    game.update(0.05);
  }
  assert.ok(game.shieldTimer < PHYSICS.SHIELD_DURATION);
  assert.ok(game.shieldTimer > 0);

  game.togglePause();
  assert.equal(game.state, 'PAUSED');
  const snap = {
    shieldTimer: game.shieldTimer,
    elapsedTime: game.elapsedTime,
    runTime: game.runTime,
    y: game.player.y,
    vy: game.player.vy,
    worldScroll: game.worldScroll,
  };
  for (let i = 0; i < 20; i++) game.update(0.05);

  assert.deepEqual(
    {
      shieldTimer: game.shieldTimer,
      elapsedTime: game.elapsedTime,
      runTime: game.runTime,
      y: game.player.y,
      vy: game.player.vy,
      worldScroll: game.worldScroll,
    },
    snap,
    '暂停期间所有计时与物理量必须严格冻结',
  );

  game.togglePause();
  assert.equal(game.state, 'PLAYING');
  game.update(0.05);
  assert.ok(Math.abs(game.shieldTimer - (snap.shieldTimer - 0.05)) < 1e-9, '恢复后护盾计时应从冻结值继续');
  assert.ok(game.elapsedTime > snap.elapsedTime);
});
