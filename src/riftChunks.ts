import {
  minRunwayForSpeed,
  type GeneratedChunk,
} from './chunks.ts';
import {
  PHYSICS,
  RIFT,
  WORLD,
  type Dimension,
  type EnergyOrb,
  type GravityDir,
  type Hazard,
  type HazardKind,
  type Platform,
  type Rect,
} from './types.ts';

export type RiftPatternName =
  | 'rift_bridge'
  | 'phase_lasers'
  | 'gravity_tunnel'
  | 'mirror_maze'
  | 'void_stairs'
  | 'rift_corridor'
  | 'four_quadrants'
  | 'collapsing_rift';

export const ALL_RIFT_PATTERNS: readonly RiftPatternName[] = [
  'rift_bridge',
  'phase_lasers',
  'gravity_tunnel',
  'mirror_maze',
  'void_stairs',
  'rift_corridor',
  'four_quadrants',
  'collapsing_rift',
];

export interface RiftAbilityFlags {
  dimension: boolean;
  gravity: boolean;
}

export interface RiftPlayabilityReport {
  ok: boolean;
  reason?: string;
}

export function isEntityActiveInDimension(entityDim: Dimension | 'both' | undefined, activeDim: Dimension): boolean {
  return !entityDim || entityDim === 'both' || entityDim === activeDim;
}

function shrinkBox(r: Rect, ratio: number): Rect {
  const dx = (r.w * ratio) / 2;
  const dy = (r.h * ratio) / 2;
  return { x: r.x + dx, y: r.y + dy, w: r.w - dx * 2, h: r.h - dy * 2 };
}

function boxesOverlap(a: Rect, b: Rect): boolean {
  return a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;
}

/**
 * Generates v1.6 Dimensional Rift chunks across all 8 required templates.
 * Spacing accounts for RIFT.DIM_COOLDOWN (0.6s), RIFT.GRAVITY_COOLDOWN (1.0s),
 * gravity fall transit time, and human reaction margins at all difficulty tiers.
 */
export class RiftChunkGenerator {
  private nextId = 50000;
  private lastPattern: RiftPatternName | null = null;

  public reset(): void {
    this.nextId = 50000;
    this.lastPattern = null;
  }

  private allocId(): number {
    return this.nextId++;
  }

  private makeGround(
    x: number,
    w: number,
    dimension: Dimension | 'both' = 'both',
    collapsible = false,
  ): Platform {
    return {
      id: this.allocId(),
      x,
      y: WORLD.GROUND_Y,
      w,
      h: WORLD.GROUND_THICKNESS,
      oneWay: false,
      tier: 0,
      dimension,
      ceiling: false,
      collapsible,
      collapseTimer: collapsible ? RIFT.COLLAPSE_WARN_TIME : undefined,
      collapsed: false,
    };
  }

  private makeCeiling(
    x: number,
    w: number,
    dimension: Dimension | 'both' = 'both',
    oneWay = false,
  ): Platform {
    return {
      id: this.allocId(),
      x,
      y: RIFT.CEILING_Y - RIFT.CEILING_THICKNESS,
      w,
      h: RIFT.CEILING_THICKNESS,
      oneWay,
      tier: 0,
      dimension,
      ceiling: true,
    };
  }

  private makeRail(
    x: number,
    y: number,
    w: number,
    dimension: Dimension | 'both' = 'both',
    tier: 1 | 2 = 1,
    collapsible = false,
  ): Platform {
    return {
      id: this.allocId(),
      x,
      y,
      w,
      h: WORLD.RAIL_THICKNESS,
      oneWay: true,
      tier,
      dimension,
      ceiling: false,
      collapsible,
      collapseTimer: collapsible ? RIFT.COLLAPSE_WARN_TIME : undefined,
      collapsed: false,
    };
  }

  private makeHazard(
    kind: HazardKind,
    x: number,
    y: number,
    w: number,
    h: number,
    dimension: Dimension | 'both' = 'both',
    ceiling = false,
  ): Hazard {
    return {
      id: this.allocId(),
      kind,
      x,
      y,
      w,
      h,
      baseY: y,
      bobAmp: 0,
      bobPhase: 0,
      dimension,
      ceiling,
    };
  }

  private makeOrbLine(
    startX: number,
    y: number,
    count: number,
    spacing: number,
    dimension: Dimension | 'both' = 'both',
  ): EnergyOrb[] {
    const out: EnergyOrb[] = [];
    for (let i = 0; i < count; i++) {
      out.push({
        id: this.allocId(),
        x: startX + i * spacing,
        y,
        radius: 10,
        collected: false,
        dimension,
      });
    }
    return out;
  }

  public getAllowedPatterns(abilities: RiftAbilityFlags, difficultyIndex: number): RiftPatternName[] {
    const list: RiftPatternName[] = [];
    if (abilities.dimension) {
      list.push('rift_bridge', 'phase_lasers', 'void_stairs', 'rift_corridor');
      if (difficultyIndex >= 1) list.push('collapsing_rift');
    }
    if (abilities.gravity) {
      list.push('gravity_tunnel', 'mirror_maze');
      if (!abilities.dimension) list.push('collapsing_rift');
    }
    if (abilities.dimension && abilities.gravity) {
      list.push('four_quadrants');
    }
    return list;
  }

  public generateNext(
    startX: number,
    speed: number,
    difficultyIndex: number,
    abilities: RiftAbilityFlags,
    forcedPattern?: RiftPatternName,
  ): GeneratedChunk {
    const allowed = this.getAllowedPatterns(abilities, difficultyIndex);
    let chosen: RiftPatternName;
    if (forcedPattern) {
      chosen = forcedPattern;
    } else {
      const pool = allowed.filter((p) => p !== this.lastPattern);
      const pickFrom = pool.length > 0 ? pool : allowed;
      chosen = pickFrom[Math.floor(Math.random() * pickFrom.length)] ?? 'rift_bridge';
    }
    this.lastPattern = chosen;
    return this.buildPattern(chosen, startX, speed, difficultyIndex);
  }

  public buildPattern(
    name: RiftPatternName,
    startX: number,
    speed: number,
    difficultyIndex: number,
  ): GeneratedChunk {
    const runway = Math.max(240, minRunwayForSpeed(speed, difficultyIndex));
    const dimSpacing = Math.max(300, Math.round(speed * (RIFT.DIM_COOLDOWN + 0.24)));
    const gravSpacing = Math.max(460, Math.round(speed * (RIFT.GRAVITY_COOLDOWN + 0.34)));

    const platforms: Platform[] = [];
    const hazards: Hazard[] = [];
    const orbs: EnergyOrb[] = [];
    let cursor = startX;

    switch (name) {
      case 'rift_bridge': {
        // 1. 维度断桥：现实轨道断裂，切换虚拟维度桥面通过
        platforms.push(this.makeGround(cursor, runway, 'both'));
        cursor += runway;
        const bridgeW = Math.max(280, Math.round(speed * 0.78));
        platforms.push(this.makeGround(cursor, bridgeW, 'virtual'));
        orbs.push(...this.makeOrbLine(cursor + 56, WORLD.GROUND_Y - 30, 4, 52, 'virtual'));
        cursor += bridgeW;
        platforms.push(this.makeGround(cursor, runway, 'both'));
        cursor += runway;
        break;
      }

      case 'phase_lasers': {
        // 2. 相位激光：现实与虚拟维度交替出现高墙激光，需按冷却节奏切换
        const totalW = runway + dimSpacing * 2 + runway;
        platforms.push(this.makeGround(cursor, totalW, 'both'));
        const x1 = cursor + runway;
        const x2 = x1 + dimSpacing;
        hazards.push(this.makeHazard('barrier', x1, WORLD.GROUND_Y - 128, 26, 128, 'real', false));
        orbs.push(...this.makeOrbLine(x1 - 24, WORLD.GROUND_Y - 32, 3, 44, 'virtual'));
        hazards.push(this.makeHazard('barrier', x2, WORLD.GROUND_Y - 128, 26, 128, 'virtual', false));
        orbs.push(...this.makeOrbLine(x2 - 24, WORLD.GROUND_Y - 32, 3, 44, 'real'));
        cursor += totalW;
        break;
      }

      case 'gravity_tunnel': {
        // 3. 重力隧道：地面铺满危险机关，反转重力沿天花板安全冲刺
        const tunnelW = Math.max(440, Math.round(speed * (RIFT.GRAVITY_COOLDOWN + 0.3)));
        const totalW = runway + tunnelW + runway;
        platforms.push(this.makeGround(cursor, totalW, 'both'));
        platforms.push(this.makeCeiling(cursor + 40, totalW - 80, 'both'));
        // Dense ground spikes inside tunnel
        const spikeStart = cursor + runway;
        for (let sx = spikeStart; sx < spikeStart + tunnelW - 44; sx += 58) {
          hazards.push(this.makeHazard('spike', sx, WORLD.GROUND_Y - 32, 34, 32, 'both', false));
        }
        // Safe ceiling guide orbs
        orbs.push(...this.makeOrbLine(spikeStart + 40, RIFT.CEILING_Y + 30, 5, 64, 'both'));
        cursor += totalW;
        break;
      }

      case 'mirror_maze': {
        // 4. 镜像迷宫：地面与天花板交替出现障碍，连续反转重力
        const totalW = runway + gravSpacing * 2 + runway;
        platforms.push(this.makeGround(cursor, totalW, 'both'));
        platforms.push(this.makeCeiling(cursor + 30, totalW - 60, 'both'));
        const x1 = cursor + runway;
        const x2 = x1 + gravSpacing;
        // Ground hazard -> flip to ceiling
        hazards.push(this.makeHazard('barrier', x1, WORLD.GROUND_Y - 118, 28, 118, 'both', false));
        orbs.push(...this.makeOrbLine(x1 + 30, RIFT.CEILING_Y + 32, 3, 50, 'both'));
        // Ceiling hazard -> flip back to ground
        hazards.push(this.makeHazard('barrier', x2, RIFT.CEILING_Y, 28, 118, 'both', true));
        orbs.push(...this.makeOrbLine(x2 + 30, WORLD.GROUND_Y - 32, 3, 50, 'both'));
        cursor += totalW;
        break;
      }

      case 'void_stairs': {
        // 5. 虚空阶梯：双维度平台交错悬空，空中切换落脚
        platforms.push(this.makeGround(cursor, runway, 'both'));
        cursor += runway;
        const gap = 82;
        const stepW = Math.max(210, Math.round(speed * 0.56));
        cursor += gap;
        platforms.push(this.makeRail(cursor, WORLD.TIER1_Y, stepW, 'real', 1));
        orbs.push(...this.makeOrbLine(cursor + 36, WORLD.TIER1_Y - 28, 3, 46, 'real'));
        cursor += stepW + gap;
        platforms.push(this.makeRail(cursor, WORLD.TIER1_Y - 20, stepW + 30, 'virtual', 1));
        orbs.push(...this.makeOrbLine(cursor + 40, WORLD.TIER1_Y - 48, 3, 48, 'virtual'));
        cursor += stepW + 30 + gap;
        platforms.push(this.makeGround(cursor, runway, 'both'));
        cursor += runway;
        break;
      }

      case 'rift_corridor': {
        // 6. 裂缝走廊：跳跃/切维/滑铲连续配合
        const totalW = runway + dimSpacing + 280 + runway;
        platforms.push(this.makeGround(cursor, totalW, 'both'));
        const x1 = cursor + runway;
        // Real dimension tall barrier -> switch to virtual
        hazards.push(this.makeHazard('barrier', x1, WORLD.GROUND_Y - 124, 26, 124, 'real', false));
        // Overhead laser in both dimensions -> slide under!
        const x2 = x1 + dimSpacing;
        hazards.push(this.makeHazard('laser_low', x2, WORLD.GROUND_Y - 36 - 26, 92, 26, 'both', false));
        orbs.push(...this.makeOrbLine(x2 + 12, WORLD.GROUND_Y - 16, 3, 30, 'both'));
        // Virtual low spike -> jump over or switch back to real!
        const x3 = x2 + 280;
        hazards.push(this.makeHazard('spike', x3, WORLD.GROUND_Y - 32, 32, 32, 'virtual', false));
        cursor += totalW;
        break;
      }

      case 'four_quadrants': {
        // 7. 四象限空间：青蓝地面 -> 青蓝天花板 -> 红色天花板 -> 红色地面
        const seg = gravSpacing;
        // Entry both ground
        platforms.push(this.makeGround(cursor, runway, 'both'));
        cursor += runway;
        // Q1: Real ground -> transitions to Q2 Real ceiling (overlap 140px for safe gravity flip)
        const q1Start = cursor;
        platforms.push(this.makeGround(q1Start, seg * 0.55, 'real'));
        platforms.push(this.makeCeiling(q1Start + seg * 0.25, seg * 0.9, 'real'));
        orbs.push(...this.makeOrbLine(q1Start + seg * 0.45, RIFT.CEILING_Y + 32, 3, 48, 'real'));
        // Q3: Virtual ceiling (overlaps real ceiling end by 60px for smooth mid-run dim shift)
        const q3Start = q1Start + seg * 1.1;
        platforms.push(this.makeCeiling(q3Start, seg * 0.95, 'virtual'));
        orbs.push(...this.makeOrbLine(q3Start + 60, RIFT.CEILING_Y + 32, 3, 48, 'virtual'));
        // Q4: Virtual ground (overlaps virtual ceiling end for smooth gravity flip back down)
        const q4Start = q3Start + seg * 0.65;
        platforms.push(this.makeGround(q4Start, seg * 0.75, 'virtual'));
        orbs.push(...this.makeOrbLine(q4Start + 80, WORLD.GROUND_Y - 32, 3, 48, 'virtual'));
        // Safe both exit runway
        const exitStart = q4Start + seg * 0.75;
        platforms.push(this.makeGround(exitStart, runway, 'both'));
        cursor = exitStart + runway;
        break;
      }

      case 'collapsing_rift': {
        // 8. 维度崩塌：现实崩塌轨道（预警后消失）+ 稳定虚拟轨道/天花板保底路线
        platforms.push(this.makeGround(cursor, runway, 'both'));
        cursor += runway;
        const segW = Math.max(240, Math.round(speed * 0.65));
        platforms.push(this.makeGround(cursor, segW, 'real', true));
        platforms.push(this.makeGround(cursor + segW + 24, segW, 'real', true));
        // Stable alternate routes: virtual bridge & ceiling track so both dim-only and grav-only can clear cleanly
        platforms.push(this.makeGround(cursor, segW * 2 + 24, 'virtual', false));
        platforms.push(this.makeCeiling(cursor - 40, segW * 2 + 104, 'both', false));
        orbs.push(...this.makeOrbLine(cursor + 48, WORLD.GROUND_Y - 32, 4, 56, 'virtual'));
        cursor += segW * 2 + 24;
        platforms.push(this.makeGround(cursor, runway, 'both'));
        cursor += runway;
        break;
      }
    }

    return {
      name,
      startX,
      endX: cursor,
      platforms,
      hazards,
      orbs,
    };
  }
}

interface RiftSimState {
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

/**
 * Real-physics BFS reachability validator for Rift chunks (test-time verification).
 * Verifies shield-free, default-skin clearability with exact cooldowns & gravity/dimension physics.
 */
export function verifyRiftChunkPlayable(
  chunk: GeneratedChunk,
  speed: number,
  abilities: RiftAbilityFlags,
  dt = 1 / 60,
): RiftPlayabilityReport {
  const { platforms, hazards, startX, endX } = chunk;
  const startPlatform = platforms.find(
    (p) => !p.ceiling && !p.oneWay && isEntityActiveInDimension(p.dimension, 'real') && p.x <= startX + 20 && p.x + p.w > startX + 20,
  );
  if (!startPlatform) {
    return { ok: false, reason: `${chunk.name}: missing safe starting ground platform in real dimension` };
  }

  let frontier: RiftSimState[] = [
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

  // Actions: 0=run, 1=jump, 2=slide, 3=dimSwitch, 4=gravFlip
  const actions: number[] = [0, 1, 2];
  if (abilities.dimension) actions.push(3);
  if (abilities.gravity) actions.push(4);

  const stepX = speed * dt;
  const maxSteps = Math.ceil((endX - startX + 40) / stepX);
  const isCollapsedAtX = (p: Platform, simX: number): boolean => {
    if (p.collapsed) return true;
    if (!p.collapsible) return false;
    // Trigger starts when player is RIFT.COLLAPSE_TRIGGER_DIST ahead of platform left edge.
    const triggerX = p.x - RIFT.COLLAPSE_TRIGGER_DIST;
    if (simX < triggerX) return false;
    const elapsedSinceTrigger = (simX - triggerX) / speed;
    return elapsedSinceTrigger >= (p.collapseTimer ?? RIFT.COLLAPSE_WARN_TIME);
  };

  for (let step = 0; step < maxSteps; step++) {
    const x = startX + 16 + step * stepX;
    if (x >= endX - 24) {
      return { ok: true };
    }

    const nextMap = new Map<string, RiftSimState>();

    for (const prev of frontier) {
      for (const action of actions) {
        let { y, vy, grounded, standingPlatformId, sliding, slideTimer, coyoteTimer, dim, dimCd, grav, gravCd } = prev;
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

        const key = `${Math.round(y / 10)}|${Math.round(vy / 100)}|${grounded ? 1 : 0}|${sliding ? 1 : 0}|${dim}|${Math.ceil(dimCd * 5)}|${grav}|${Math.ceil(gravCd * 5)}`;
        const existing = nextMap.get(key);
        if (
          !existing ||
          gravCd < existing.gravCd ||
          dimCd < existing.dimCd ||
          Math.abs(vy) > Math.abs(existing.vy)
        ) {
          nextMap.set(key, {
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
    }

    frontier = Array.from(nextMap.values());
    if (frontier.length === 0) {
      return { ok: false, reason: `${chunk.name}: no survivable path past x=${Math.round(x)}` };
    }
  }

  return { ok: true };
}
