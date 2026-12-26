import assert from 'node:assert/strict';
import test from 'node:test';
import { NeonRunnerGame, type HudSnapshot } from '../src/game.ts';
import { SKINS, type SkinPerks } from '../src/skins.ts';
import { PHYSICS, WORLD, type Particle, type SkinId } from '../src/types.ts';

// QA 回归：按 SPEC §8 黑盒验证 8 款皮肤的技能、碰撞箱与动作特效；只导入 src/，不改实现。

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

interface ExpectedSkin {
  id: SkinId;
  tier: 0 | 1 | 2 | 3 | 4 | 5;
  cost: number;
  perks: SkinPerks;
}

// 期望值独立抄自 SPEC §8，不读取 src/skins.ts 的 perks，避免“实现抄自己”的假通过。
const EXPECTED_SKINS: ExpectedSkin[] = [
  {
    id: 'default',
    tier: 0,
    cost: 0,
    perks: {
      orbMagnetRadius: 0,
      comboWindow: 2.6,
      nearMissBonus: 30,
      shieldChargeCost: 10,
      shieldDuration: 12,
      startShieldDuration: 0,
      orbScoreMultiplier: 1,
    },
  },
  {
    id: 'volt',
    tier: 1,
    cost: 40,
    perks: {
      orbMagnetRadius: 32,
      comboWindow: 2.6,
      nearMissBonus: 30,
      shieldChargeCost: 10,
      shieldDuration: 12,
      startShieldDuration: 0,
      orbScoreMultiplier: 1,
    },
  },
  {
    id: 'emerald',
    tier: 1,
    cost: 150,
    perks: {
      orbMagnetRadius: 0,
      comboWindow: 3.4,
      nearMissBonus: 30,
      shieldChargeCost: 10,
      shieldDuration: 12,
      startShieldDuration: 0,
      orbScoreMultiplier: 1.1,
    },
  },
  {
    id: 'crimson',
    tier: 2,
    cost: 320,
    perks: {
      orbMagnetRadius: 0,
      comboWindow: 3.8,
      nearMissBonus: 60,
      shieldChargeCost: 10,
      shieldDuration: 12,
      startShieldDuration: 0,
      orbScoreMultiplier: 1,
    },
  },
  {
    id: 'frost',
    tier: 2,
    cost: 550,
    perks: {
      orbMagnetRadius: 28,
      comboWindow: 2.6,
      nearMissBonus: 30,
      shieldChargeCost: 9,
      shieldDuration: 14,
      startShieldDuration: 0,
      orbScoreMultiplier: 1,
    },
  },
  {
    id: 'solar',
    tier: 3,
    cost: 900,
    perks: {
      orbMagnetRadius: 0,
      comboWindow: 2.6,
      nearMissBonus: 30,
      shieldChargeCost: 8,
      shieldDuration: 16,
      startShieldDuration: 0,
      orbScoreMultiplier: 1.15,
    },
  },
  {
    id: 'ghost',
    tier: 4,
    cost: 1400,
    perks: {
      orbMagnetRadius: 44,
      comboWindow: 3.4,
      nearMissBonus: 45,
      shieldChargeCost: 9,
      shieldDuration: 15,
      startShieldDuration: 8,
      orbScoreMultiplier: 1.25,
    },
  },
  {
    id: 'apex',
    tier: 5,
    cost: 2400,
    perks: {
      orbMagnetRadius: 58,
      comboWindow: 4.2,
      nearMissBonus: 90,
      shieldChargeCost: 7,
      shieldDuration: 18,
      startShieldDuration: 12,
      orbScoreMultiplier: 1.5,
    },
  },
];

function makeGame(skin: SkinId = 'default', hud?: HudSnapshot[]): Game {
  const game = new NeonRunnerGame({
    onStateChange: () => {},
    onHudUpdate: (snapshot) => {
      hud?.push(snapshot);
    },
    onMilestone: () => {},
    onSaveChange: () => {},
  });
  game.save = {
    ...game.save,
    unlockedSkins: SKINS.map((s) => s.id),
    equippedSkin: skin,
    seenTutorial: true,
  };
  return game;
}

/** 开始一局长直地面、无危险、无光粒的受控场景。 */
function startFlat(skin: SkinId = 'default', hud?: HudSnapshot[]): Game {
  const game = makeGame(skin, hud);
  game.startRun();
  game.platforms = [
    { id: 10, x: -4000, y: WORLD.GROUND_Y, w: 40000, h: WORLD.GROUND_THICKNESS, oneWay: false, tier: 0 },
  ];
  game.hazards = [];
  game.orbs = [];
  game.particles = [];
  game.afterimages = [];
  game.floatingTexts = [];
  game.player.x = WORLD.PLAYER_X;
  game.player.y = WORLD.GROUND_Y;
  game.player.vy = 0;
  game.player.grounded = true;
  game.player.standingPlatformId = 10;
  game.player.standingOneWay = false;
  game.player.sliding = false;
  game.player.slideTimer = 0;
  game.player.jumpBufferTimer = 0;
  game.player.jumpHeld = false;
  game.player.downHeld = false;
  return game;
}

function advanceSafely(game: Game, seconds: number): void {
  const frames = Math.ceil(seconds * 60 - 1e-9);
  for (let i = 0; i < frames; i++) {
    game.hazards = [];
    game.orbs = [];
    game.update(1 / 60);
  }
}

function localShrink(rect: { x: number; y: number; w: number; h: number }, ratio: number) {
  const dx = (rect.w * ratio) / 2;
  const dy = (rect.h * ratio) / 2;
  return { x: rect.x + dx, y: rect.y + dy, w: Math.max(2, rect.w - dx * 2), h: Math.max(2, rect.h - dy * 2) };
}

test('skins: 8 ids follow the SPEC ladder, prices strictly increase and total 5760', () => {
  assert.deepEqual(
    SKINS.map((s) => s.id),
    ['default', 'volt', 'emerald', 'crimson', 'frost', 'solar', 'ghost', 'apex'],
  );
  assert.deepEqual(
    SKINS.map((s) => s.cost),
    [0, 40, 150, 320, 550, 900, 1400, 2400],
  );
  assert.deepEqual(SKINS.map((s) => s.tier), [0, 1, 1, 2, 2, 3, 4, 5]);
  for (let i = 1; i < SKINS.length; i++) {
    assert.ok(SKINS[i].cost > SKINS[i - 1].cost, `${SKINS[i].id} 价格应严格高于 ${SKINS[i - 1].id}`);
  }
  assert.equal(SKINS.reduce((sum, s) => sum + s.cost, 0), 5760);
});

test('skins: every SKINS entry exposes exactly the SPEC §8 perks', () => {
  assert.deepEqual(
    SKINS.map((s) => ({ id: s.id, tier: s.tier, cost: s.cost, perks: s.perks })),
    EXPECTED_SKINS,
  );
  assert.equal(new Set(SKINS.map((s) => s.id)).size, 8);
});

test('default skin: every perk mirrors the original PHYSICS baseline', () => {
  const defaultSkin = SKINS.find((s) => s.id === 'default');
  assert.ok(defaultSkin);
  assert.deepEqual(defaultSkin.perks, {
    orbMagnetRadius: 0,
    comboWindow: PHYSICS.COMBO_WINDOW,
    nearMissBonus: PHYSICS.NEAR_MISS_BONUS,
    shieldChargeCost: PHYSICS.SHIELD_CHARGE_COST,
    shieldDuration: PHYSICS.SHIELD_DURATION,
    startShieldDuration: 0,
    orbScoreMultiplier: 1,
  });
  assert.equal(defaultSkin.cost, 0);
  assert.equal(defaultSkin.tier, 0);
});

test('skins: sequential purchase spends exact 5760, unlocks in order and activates each perk set', () => {
  const game = makeGame('default');
  game.save = { ...game.save, totalEnergy: 5760, unlockedSkins: ['default'], equippedSkin: 'default' };

  let spent = 0;
  for (let i = 1; i < EXPECTED_SKINS.length; i++) {
    const expected = EXPECTED_SKINS[i];
    assert.equal(game.getNextUnlockableSkin()?.id, expected.id, '下一款可解锁皮肤应按价格阶梯推进');
    const before = game.bonusScore;
    const result = game.selectOrBuySkin(expected.id);
    assert.equal(result.ok, true, `${expected.id} 应可购买`);
    assert.equal(result.status, 'unlocked');
    spent += expected.cost;
    assert.equal(game.save.totalEnergy, 5760 - spent);
    assert.deepEqual(game.save.unlockedSkins, EXPECTED_SKINS.slice(0, i + 1).map((s) => s.id));
    assert.equal(game.getEquippedSkin().id, expected.id);
    assert.deepEqual(game.getSkinPerks(), expected.perks);
    assert.equal(game.bonusScore, before, '购买皮肤不应直接改写当局分数');
  }
  assert.equal(game.getNextUnlockableSkin(), null);
  assert.equal(game.save.totalEnergy, 0);
  assert.equal(game.getEquippedSkin().id, 'apex');
});

test('skins: visual and hurt boxes plus base jump/slide kinematics stay identical across all 8 skins', () => {
  for (const expected of EXPECTED_SKINS) {
    const game = startFlat(expected.id);

    const standVisual = game.getPlayerVisualRect();
    const standHurt = game.getPlayerHurtbox();
    assert.deepEqual(
      standVisual,
      {
        x: WORLD.PLAYER_X,
        y: WORLD.GROUND_Y - WORLD.PLAYER_STAND_H,
        w: WORLD.PLAYER_STAND_W,
        h: WORLD.PLAYER_STAND_H,
      },
      `${expected.id} 站立碰撞箱不得改变`,
    );
    assert.deepEqual(standHurt, localShrink(standVisual, WORLD.HITBOX_SHRINK));

    game.player.sliding = true;
    const slideVisual = game.getPlayerVisualRect();
    const slideHurt = game.getPlayerHurtbox();
    assert.deepEqual(
      slideVisual,
      {
        x: WORLD.PLAYER_X,
        y: WORLD.GROUND_Y - WORLD.PLAYER_SLIDE_H,
        w: WORLD.PLAYER_SLIDE_W,
        h: WORLD.PLAYER_SLIDE_H,
      },
      `${expected.id} 滑铲碰撞箱不得改变`,
    );
    assert.deepEqual(slideHurt, localShrink(slideVisual, WORLD.HITBOX_SHRINK));

    const jumpGame = startFlat(expected.id);
    jumpGame.onJumpPress('keyboard');
    assert.equal(jumpGame.player.vy, PHYSICS.JUMP_VELOCITY, `${expected.id} 起跳初速度不得改变`);

    const slideGame = startFlat(expected.id);
    slideGame.onDownPress('keyboard');
    assert.equal(slideGame.player.sliding, true);
    assert.equal(slideGame.player.slideTimer, PHYSICS.KEYBOARD_MIN_SLIDE_DURATION);
  }
});

test('magnet pickup: volt/frost/ghost/apex actually pull in orbs beyond normal reach, with radius tiering', () => {
  // 玩家站立视觉盒中心 (172,342)，普通拾取盒左右/上各扩 10px；探针球半径 8。
  // dy=58 距中心 58px：只有磁吸半径 >=28 的皮肤能吸入；dy=72：只有 ghost(44)/apex(58) 能吸入。
  const expectations: Record<SkinId, { near: boolean; far: boolean }> = {
    default: { near: false, far: false },
    volt: { near: true, far: false },
    emerald: { near: false, far: false },
    crimson: { near: false, far: false },
    frost: { near: true, far: false },
    solar: { near: false, far: false },
    ghost: { near: true, far: true },
    apex: { near: true, far: true },
  };

  for (const expected of EXPECTED_SKINS) {
    for (const offset of [58, 72] as const) {
      const game = startFlat(expected.id);
      const vis = game.getPlayerVisualRect();
      const orb = {
        id: 777,
        x: vis.x + vis.w / 2,
        y: vis.y + vis.h / 2 - offset,
        radius: 8,
        collected: false,
      };
      game.orbs = [orb];

      for (let i = 0; i < 30 && !orb.collected; i++) {
        game.hazards = [];
        game.orbs = game.orbs.filter((o) => o === orb);
        game.update(1 / 60);
      }

      const shouldPickup = offset === 58 ? expectations[expected.id].near : expectations[expected.id].far;
      assert.equal(
        orb.collected,
        shouldPickup,
        `${expected.id} 在 dy=${offset} 的磁吸拾取结果应为 ${shouldPickup}`,
      );
      assert.equal(game.runEnergy, shouldPickup ? 1 : 0, `${expected.id} 光粒应只被计分一次`);
      if (!shouldPickup) {
        assert.equal(game.bonusScore, 0);
        assert.ok(orb.x < vis.x, '无磁吸时只随世界左移，不会被吸到玩家附近');
      }
    }
  }
});

test('orb rewards: emerald/solar/ghost/apex multipliers apply to real pickup scoring', () => {
  for (const expected of EXPECTED_SKINS) {
    const game = startFlat(expected.id);
    const before = game.bonusScore;
    game.collectOrbReward(200, 300);
    const gain = Math.round(PHYSICS.ORB_SCORE_BONUS * expected.perks.orbScoreMultiplier);
    assert.equal(
      game.bonusScore - before,
      gain,
      `${expected.id} 单颗光粒得分应为 round(${PHYSICS.ORB_SCORE_BONUS}×${expected.perks.orbScoreMultiplier})`,
    );
  }
});

test('combo windows: long-window skins survive past the 2.6s default window, reset on pickup, then expire', () => {
  for (const expected of EXPECTED_SKINS) {
    const game = startFlat(expected.id);
    game.shieldTimer = 0;
    const window = expected.perks.comboWindow;

    game.collectOrbReward(200, 300);
    assert.equal(game.comboTimer, window, `${expected.id} 首次拾取应写入皮肤连击窗口`);
    assert.equal(game.comboCount, 1);

    advanceSafely(game, 2.7);
    const survivesDefaultWindow = window > 2.8;
    if (survivesDefaultWindow) {
      assert.ok(game.comboTimer > 0, `${expected.id} 在 2.7s 后连击不应提前断开`);
      assert.equal(game.comboCount, 1);
      assert.equal(game.comboMultiplier, 1);
    } else {
      assert.equal(game.comboTimer, 0, `${expected.id} 的默认窗口应在 2.7s 后过期`);
      assert.equal(game.comboCount, 0);
      assert.equal(game.comboMultiplier, 1);
    }

    game.collectOrbReward(200, 300);
    assert.equal(game.comboTimer, window, `${expected.id} 新拾取应重新充满连击窗口`);
    assert.equal(game.comboCount, survivesDefaultWindow ? 2 : 1);

    advanceSafely(game, window + 0.05);
    assert.equal(game.comboTimer, 0, `${expected.id} 连击窗口 ${window}s 到期后应清零`);
    assert.equal(game.comboCount, 0);
    assert.equal(game.comboMultiplier, 1);
  }
});

test('near-miss: every skin pays exactly its own bonus once on full clearance', () => {
  for (const expected of EXPECTED_SKINS) {
    const game = startFlat(expected.id);
    const vis = game.getPlayerVisualRect();
    const y = vis.y - 35; // 擦边安全高度：不碰 hurtbox，只进入向外 10px 的 grazeBox
    game.hazards = [
      {
        id: 888,
        kind: 'spike',
        x: vis.x + vis.w + 3,
        y,
        w: 24,
        h: 32,
        baseY: y,
        bobAmp: 0,
        bobPhase: 0,
      },
    ];

    game.update(0.001);
    assert.equal(game.state, 'PLAYING');
    assert.equal(game.nearMissCount, 0);
    assert.equal(game.bonusScore, 0);

    for (let i = 0; i < 20 && game.nearMissCount === 0; i++) {
      game.orbs = [];
      game.update(0.05);
    }
    assert.equal(game.state, 'PLAYING');
    assert.equal(game.nearMissCount, 1, `${expected.id} 应结算一次擦边`);
    assert.equal(
      game.bonusScore,
      expected.perks.nearMissBonus,
      `${expected.id} 擦边奖励应为 ${expected.perks.nearMissBonus}`,
    );

    const afterAward = game.bonusScore;
    for (let i = 0; i < 20; i++) {
      game.orbs = [];
      game.update(0.05);
    }
    assert.equal(game.nearMissCount, 1, `${expected.id} 同一障碍不得重复结算擦边`);
    assert.equal(game.bonusScore, afterAward);
  }
});

test('shield skills: each skin charges at its own orb cost, grants its own duration, and overcharges with +200', () => {
  for (const expected of EXPECTED_SKINS) {
    const game = startFlat(expected.id);
    game.shieldTimer = 0; // 单独验证“集满充盾”，开局盾由下一条用例覆盖
    game.invulnTimer = 0;
    const { shieldChargeCost: cost, shieldDuration: duration, orbScoreMultiplier: orbMult } = expected.perks;

    for (let i = 1; i < cost; i++) {
      game.collectOrbReward(200, 300);
      assert.equal(game.shieldCharge, i, `${expected.id} 第 ${i} 颗应只累积充能`);
      assert.equal(game.shieldActive, false, `${expected.id} 未达到 ${cost} 颗前不应开盾`);
      assert.equal(game.shieldTimer, 0);
    }

    let before = game.bonusScore;
    game.collectOrbReward(200, 300);
    const comboAtCost = Math.min(PHYSICS.MAX_COMBO_MULTIPLIER, 1 + Math.floor(cost / 4));
    const orbGainAtCost = Math.round(PHYSICS.ORB_SCORE_BONUS * comboAtCost * orbMult);
    assert.equal(game.shieldCharge, 0, `${expected.id} 达到 ${cost} 颗后充能应清零`);
    assert.equal(game.shieldActive, true);
    assert.equal(game.shieldTimer, duration, `${expected.id} 开盾持续时间应为 ${duration}s`);
    assert.equal(
      game.bonusScore - before,
      orbGainAtCost + PHYSICS.SHIELD_BONUS_SCORE,
      `${expected.id} 开盾应额外奖励 ${PHYSICS.SHIELD_BONUS_SCORE} 分`,
    );

    game.shieldTimer = 1; // 刻意压低计时，验证过载会刷新回该皮肤的完整时长
    for (let i = 1; i < cost; i++) {
      game.collectOrbReward(200, 300);
      assert.equal(game.shieldActive, true);
      assert.equal(game.shieldCharge, i);
    }
    before = game.bonusScore;
    game.collectOrbReward(200, 300);
    const comboAtOvercharge = Math.min(PHYSICS.MAX_COMBO_MULTIPLIER, 1 + Math.floor((cost * 2) / 4));
    const orbGainAtOvercharge = Math.round(PHYSICS.ORB_SCORE_BONUS * comboAtOvercharge * orbMult);
    assert.equal(game.shieldCharge, 0);
    assert.equal(game.shieldActive, true);
    assert.equal(game.shieldTimer, duration, `${expected.id} 过载应刷新回 ${duration}s`);
    assert.equal(
      game.bonusScore - before,
      orbGainAtOvercharge + PHYSICS.OVERCHARGE_BONUS_SCORE,
      `${expected.id} 过载应额外奖励 ${PHYSICS.OVERCHARGE_BONUS_SCORE} 分`,
    );
  }
});

test('start shield: only ghost(8s) and apex(12s) spawn with a shield that actually blocks the first hit', () => {
  for (const expected of EXPECTED_SKINS) {
    const hud: HudSnapshot[] = [];
    const game = makeGame(expected.id, hud);
    game.startRun();

    assert.equal(game.state, 'PLAYING');
    assert.equal(game.shieldTimer, expected.perks.startShieldDuration, `${expected.id} 开局盾时长`);
    assert.equal(game.shieldActive, expected.perks.startShieldDuration > 0);
    assert.equal(game.shieldCharge, 0);
    const snapshot = hud[hud.length - 1];
    assert.ok(snapshot, `${expected.id} startRun 应推送 HUD`);
    assert.equal(snapshot.shieldChargeCost, expected.perks.shieldChargeCost);
    assert.equal(snapshot.shieldDuration, expected.perks.shieldDuration);
    assert.equal(snapshot.shieldActive, expected.perks.startShieldDuration > 0);

    // 让一个真实危险与玩家 hurtbox 重叠，验证开局盾不是只写了个计时数字。
    const vis = game.getPlayerVisualRect();
    game.hazards = [
      {
        id: 889,
        kind: 'spike',
        x: vis.x + 8,
        y: vis.y + 10,
        w: 20,
        h: 20,
        baseY: vis.y + 10,
        bobAmp: 0,
        bobPhase: 0,
      },
    ];
    game.orbs = [];
    game.update(0.016);

    if (expected.perks.startShieldDuration > 0) {
      assert.equal(game.state, 'PLAYING', `${expected.id} 开局盾应免疫第一次撞击`);
      assert.equal(game.shieldTimer, 0, '撞击后开局盾应被消耗');
      assert.ok(game.invulnTimer > 0.5, '破盾后应进入短暂无敌');
      assert.equal(game.hazards.length, 0, '被盾吸收的危险应被移除');
    } else {
      assert.equal(game.state, 'GAME_OVER', `${expected.id} 无开局盾，同一撞击应致死`);
    }
  }
});

interface FxCount {
  rings: number;
  particles: number;
  total: number;
}

const JUMP_FX_BY_TIER: ReadonlyArray<readonly [rings: number, particles: number]> = [
  [0, 8],
  [1, 12],
  [2, 14],
  [2, 18],
  [3, 22],
  [4, 30],
];
const SLIDE_FX_BY_TIER: ReadonlyArray<readonly [rings: number, particles: number]> = [
  [0, 6],
  [1, 8],
  [1, 14],
  [2, 16],
  [2, 18],
  [3, 24],
];

function countFx(particles: Particle[]): FxCount {
  let rings = 0;
  let burstParticles = 0;
  for (const p of particles) {
    if (p.shape === 'ring') rings += 1;
    else burstParticles += 1;
  }
  return { rings, particles: burstParticles, total: rings + burstParticles };
}

test('action FX: jump and slide burst rings/particles match the tier table and grow monotonically by tier', () => {
  const jumpSeen: Array<FxCount | undefined> = [];
  const slideSeen: Array<FxCount | undefined> = [];

  for (const expected of EXPECTED_SKINS) {
    const jumpGame = startFlat(expected.id);
    jumpGame.onJumpPress('keyboard');
    const jump = countFx(jumpGame.particles);
    const [wantJumpRings, wantJumpParticles] = JUMP_FX_BY_TIER[expected.tier];
    assert.deepEqual(
      jump,
      { rings: wantJumpRings, particles: wantJumpParticles, total: wantJumpRings + wantJumpParticles },
      `${expected.id} (tier ${expected.tier}) 跳跃特效数量`,
    );
    jumpSeen[expected.tier] = jump;

    const slideGame = startFlat(expected.id);
    slideGame.onDownPress('keyboard');
    const slide = countFx(slideGame.particles);
    const [wantSlideRings, wantSlideParticles] = SLIDE_FX_BY_TIER[expected.tier];
    assert.deepEqual(
      slide,
      { rings: wantSlideRings, particles: wantSlideParticles, total: wantSlideRings + wantSlideParticles },
      `${expected.id} (tier ${expected.tier}) 滑铲起始特效数量`,
    );
    slideSeen[expected.tier] = slide;
  }

  for (let tier = 1; tier <= 5; tier++) {
    const prevJump = jumpSeen[tier - 1];
    const curJump = jumpSeen[tier];
    const prevSlide = slideSeen[tier - 1];
    const curSlide = slideSeen[tier];
    assert.ok(prevJump && curJump && prevSlide && curSlide, `tier ${tier} 特效结果缺失`);
    assert.ok(curJump.rings >= prevJump.rings, `跳跃波纹环数 tier ${tier} 不应下降`);
    assert.ok(curJump.particles > prevJump.particles, `跳跃粒子数 tier ${tier} 应严格增加`);
    assert.ok(curJump.total > prevJump.total, `跳跃特效总数 tier ${tier} 应严格增加`);
    assert.ok(curSlide.rings >= prevSlide.rings, `滑铲波纹环数 tier ${tier} 不应下降`);
    assert.ok(curSlide.particles > prevSlide.particles, `滑铲粒子数 tier ${tier} 应严格增加`);
    assert.ok(curSlide.total > prevSlide.total, `滑铲特效总数 tier ${tier} 应严格增加`);
  }
});

test('action FX: the 200-particle pool cap holds after apex jump and slide bursts overflow a full pool', () => {
  const POOL_CAP = 200;
  const makeLongLivedParticle = (): Particle => ({
    x: 0,
    y: 0,
    vx: 0,
    vy: 0,
    size: 2,
    color: '#ffffff',
    alpha: 1,
    life: 10,
    maxLife: 10,
    shape: 'square',
    rotation: 0,
    vRot: 0,
  });

  for (const action of ['jump', 'slide'] as const) {
    const game = startFlat('apex');
    for (let i = 0; i < POOL_CAP; i++) game.particles.push(makeLongLivedParticle());
    if (action === 'jump') game.onJumpPress('keyboard');
    else game.onDownPress('keyboard');

    assert.ok(game.particles.length > POOL_CAP, `${action} 爆发应制造出超上限场景`);
    game.update(0);
    assert.equal(game.particles.length, POOL_CAP, `${action} 爆发后经粒子更新应被裁回 200 上限`);
    assert.ok(game.particles.every((p) => p.life > 0), '超限裁剪后不应留下已死亡粒子');
    assert.ok(
      game.particles.filter((p) => p.shape === 'ring').length <= (action === 'jump' ? 4 : 3),
      `${action} 的波纹环数不得超过最高档上限`,
    );
  }
});
