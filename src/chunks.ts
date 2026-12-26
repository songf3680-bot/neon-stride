import {
  PHYSICS,
  THEMES,
  WORLD,
  isOverheadHazard,
  type EnergyOrb,
  type Hazard,
  type HazardKind,
  type Platform,
  type Rect,
} from './types.ts';

export interface GeneratedChunk {
  name: string;
  startX: number;
  endX: number;
  platforms: Platform[];
  hazards: Hazard[];
  orbs: EnergyOrb[];
}

export interface ChunkReachabilityReport {
  ok: boolean;
  reason?: string;
}

/** Lightweight summary of the trailing end of the previous chunk for O(1) cross-chunk seam validation. */
export interface ChunkTailState {
  endX: number;
  lastHazardEndX: number;
  lastHazardKind: HazardKind | null;
  lastGapEndX: number;
}

export type DynamicSpeedStepper = (x: number, currentSpeed: number, dt: number) => number;

/** Max single-jump height derived from physics constants. */
export const MAX_JUMP_HEIGHT = (PHYSICS.JUMP_VELOCITY * PHYSICS.JUMP_VELOCITY) / (2 * PHYSICS.GRAVITY);

/** Total flat-ground airtime for a full jump. */
export const FULL_JUMP_AIR_TIME = (-2 * PHYSICS.JUMP_VELOCITY) / PHYSICS.GRAVITY;

/** Exact parabolic descending landing time to reach a platform `heightRise` above takeoff (0 = flat). */
export function jumpLandingTimeForHeight(heightRise: number): number {
  const v0 = -PHYSICS.JUMP_VELOCITY;
  const disc = v0 * v0 - 2 * PHYSICS.GRAVITY * heightRise;
  if (disc <= 0) return 0;
  return (v0 + Math.sqrt(disc)) / PHYSICS.GRAVITY;
}

/** Conservative safe horizontal gap width jumpable cleanly at a given speed. */
export function maxSafeGapForSpeed(speed: number): number {
  return Math.min(205, Math.max(84, Math.floor(speed * 0.34)));
}

/** Returns the speed the player may accelerate to if they tier-up while traversing a pre-generated chunk. */
export function nextTierSpeedForIndex(difficultyIndex: number): number {
  const nextIdx = Math.min(THEMES.length - 1, Math.max(0, difficultyIndex) + 1);
  return THEMES[nextIdx].speed;
}

/** Minimum reaction + recovery runway length between sequential actions, safe even under next-tier acceleration. */
export function minRunwayForSpeed(speed: number, difficultyIndex = 0): number {
  const tier = THEMES[Math.max(0, Math.min(THEMES.length - 1, difficultyIndex))];
  // Compute runway against the higher of current speed and next-tier speed so tier-up mid-chunk stays fair.
  const envelopeSpeed = Math.max(speed, nextTierSpeedForIndex(difficultyIndex));
  const seconds = Math.max(0.68, 0.78 * tier.paceFactor);
  return Math.max(220, Math.round(envelopeSpeed * seconds));
}

/** Required horizontal clearance after a hazard or gap, accounting for landing/slide recovery + reaction window. */
export function minSeamClearance(
  speed: number,
  prevKind: HazardKind | 'gap' | null,
): number {
  if (prevKind && prevKind !== 'gap' && isOverheadHazard(prevKind)) {
    // Min slide duration (0.34s) + standup/reaction window (~0.32s)
    return Math.max(195, Math.round(speed * (PHYSICS.KEYBOARD_MIN_SLIDE_DURATION + 0.32)));
  }
  if (prevKind === 'gap') {
    // Post-gap touchdown stabilization + reaction window
    return Math.max(185, Math.round(speed * 0.62));
  }
  // Full jump airtime (~0.628s) + landing reaction margin
  return Math.max(195, Math.round(speed * (FULL_JUMP_AIR_TIME + 0.04)));
}

/** Extracts trailing hazard/gap state from a chunk in O(k) with zero array allocations. */
export function extractChunkTail(chunk: GeneratedChunk): ChunkTailState {
  let lastHazardEndX = -Infinity;
  let lastHazardKind: HazardKind | null = null;
  for (let i = 0; i < chunk.hazards.length; i++) {
    const h = chunk.hazards[i];
    if (h.y + h.h < WORLD.GROUND_Y - 45) continue;
    const endX = h.x + h.w;
    if (endX > lastHazardEndX) {
      lastHazardEndX = endX;
      lastHazardKind = h.kind;
    }
  }

  let lastGapEndX = -Infinity;
  let prevGroundEnd = -Infinity;
  for (let i = 0; i < chunk.platforms.length; i++) {
    const p = chunk.platforms[i];
    if (p.oneWay) continue;
    if (prevGroundEnd !== -Infinity && p.x > prevGroundEnd + 1) {
      if (p.x > lastGapEndX) lastGapEndX = p.x;
    }
    if (p.x + p.w > prevGroundEnd) prevGroundEnd = p.x + p.w;
  }

  return {
    endX: chunk.endX,
    lastHazardEndX,
    lastHazardKind,
    lastGapEndX,
  };
}

/**
 * Lightweight O(k) cross-chunk seam validator (zero allocations):
 * ensures the previous chunk's trailing hazard/gap leaves enough landing, slide-finish,
 * and reaction clearance before the next chunk's first ground hazard or abyss gap.
 */
export function validateChunkSeam(
  prevTail: ChunkTailState | null,
  nextChunk: GeneratedChunk,
  speed: number,
  maxSpeedEnvelope = speed,
): ChunkReachabilityReport {
  if (!prevTail) return { ok: true };
  const spacingSpeed = Math.max(speed, maxSpeedEnvelope);

  // Find earliest ground-lane hazard or gap start in nextChunk
  let firstEventX = Infinity;
  for (let i = 0; i < nextChunk.hazards.length; i++) {
    const h = nextChunk.hazards[i];
    if (h.y + h.h >= WORLD.GROUND_Y - 45 && h.x < firstEventX) {
      firstEventX = h.x;
    }
  }

  let firstGroundEnd = -Infinity;
  for (let i = 0; i < nextChunk.platforms.length; i++) {
    const p = nextChunk.platforms[i];
    if (p.oneWay) continue;
    if (firstGroundEnd !== -Infinity && p.x > firstGroundEnd + 1) {
      if (firstGroundEnd < firstEventX) firstEventX = firstGroundEnd;
      break;
    }
    if (p.x + p.w > firstGroundEnd) firstGroundEnd = p.x + p.w;
  }

  if (firstEventX === Infinity) return { ok: true };

  if (prevTail.lastHazardEndX !== -Infinity) {
    const required = minSeamClearance(spacingSpeed, prevTail.lastHazardKind);
    const clearance = firstEventX - prevTail.lastHazardEndX;
    if (clearance < required) {
      return {
        ok: false,
        reason: `Cross-chunk seam after ${prevTail.lastHazardKind} has ${Math.round(clearance)}px < required ${required}px`,
      };
    }
  }

  if (prevTail.lastGapEndX !== -Infinity) {
    const required = minSeamClearance(spacingSpeed, 'gap');
    const clearance = firstEventX - prevTail.lastGapEndX;
    if (clearance < required) {
      return {
        ok: false,
        reason: `Cross-chunk post-gap seam has ${Math.round(clearance)}px < required ${required}px`,
      };
    }
  }

  return { ok: true };
}

/**
 * Fast O(N) runtime structural + analytical-physics chunk validator (zero heavy allocations):
 * 1) Floating rail vertical & parabolic horizontal reachability
 * 2) Ground abyss gap & floating bridge entry/exit span reachability
 * 3) Hazard physical clearability (sliding clearance under lasers/drones incl. bobAmp; jump clearance over spikes/barriers)
 * 4) Ground hazard reaction spacing & post-gap recovery at both current speed and next-tier speed envelope
 */
export function validateChunkReachability(
  chunk: GeneratedChunk,
  speed: number,
  maxSpeedEnvelope = speed,
): ChunkReachabilityReport {
  const maxFlatGap = speed * FULL_JUMP_AIR_TIME * 0.76;
  const maxStepUp = MAX_JUMP_HEIGHT * 0.82;
  const spacingSpeed = Math.max(speed, maxSpeedEnvelope);
  const minHazardReactionSpacing = Math.max(190, Math.round(spacingSpeed * 0.64));
  const minPostGapRecovery = Math.max(185, Math.round(spacingSpeed * 0.6));

  const platforms = chunk.platforms;
  const hazards = chunk.hazards;

  // 1. Check floating rail reachability using exact parabolic landing time for each height rise
  for (let i = 0; i < platforms.length; i++) {
    const p = platforms[i];
    if (p.tier === 0) continue;
    let reachable = false;
    for (let j = 0; j < platforms.length; j++) {
      if (i === j) continue;
      const other = platforms[j];
      if (other.x >= p.x) continue;
      const heightRise = other.y - p.y;
      if (heightRise > maxStepUp) continue;
      const tLand = jumpLandingTimeForHeight(Math.max(0, heightRise));
      const maxSpanForRise = speed * tLand * 0.78;
      const horizontalGap = p.x - (other.x + other.w);
      if (horizontalGap <= maxSpanForRise) {
        reachable = true;
        break;
      }
    }
    if (!reachable) {
      return { ok: false, reason: `Floating rail tier ${p.tier} at x=${p.x} lacks reachable approach` };
    }
  }

  // 2. Check consecutive ground gaps & post-gap landing recovery (platforms are added in ascending x order)
  let prevGround: Platform | null = null;
  for (let i = 0; i < platforms.length; i++) {
    const p = platforms[i];
    if (p.oneWay) continue;

    if (prevGround) {
      const gapStart = prevGround.x + prevGround.w;
      const gapEnd = p.x;
      const gapWidth = gapEnd - gapStart;

      // Verify post-gap landing recovery before any ground hazard on this landing segment
      for (let hIdx = 0; hIdx < hazards.length; hIdx++) {
        const h = hazards[hIdx];
        if (h.y + h.h >= WORLD.GROUND_Y - 45 && h.x >= gapEnd && h.x - gapEnd < minPostGapRecovery) {
          return {
            ok: false,
            reason: `Post-gap hazard clearance ${Math.round(h.x - gapEnd)}px < ${minPostGapRecovery}px`,
          };
        }
      }

      if (gapWidth > maxFlatGap) {
        // Must be bridged by floating rail(s) with safe parabolic entry & exit spans
        let reachX = gapStart;
        let reachY: number = WORLD.GROUND_Y;
        let bridgeCount = 0;
        for (let bIdx = 0; bIdx < platforms.length; bIdx++) {
          const bridge = platforms[bIdx];
          if (!bridge.oneWay || bridge.x + bridge.w <= gapStart || bridge.x >= gapEnd) continue;
          bridgeCount++;
          const rise = Math.max(0, reachY - bridge.y);
          const entrySpan = speed * jumpLandingTimeForHeight(rise) * 0.78;
          if (bridge.x - reachX > entrySpan) {
            return { ok: false, reason: `Bridge entry gap ${Math.round(bridge.x - reachX)}px exceeds safe span` };
          }
          if (bridge.x + bridge.w > reachX) {
            reachX = bridge.x + bridge.w;
            reachY = bridge.y;
          }
        }
        if (bridgeCount === 0) {
          return { ok: false, reason: `Unbridged gap of ${Math.round(gapWidth)}px exceeds safe span ${Math.round(maxFlatGap)}px` };
        }
        // Jumping down from elevated rail gives extra airtime beyond flat jump
        const dropBonus = reachY < WORLD.GROUND_Y ? 1.15 : 1;
        if (gapEnd - reachX > maxFlatGap * dropBonus) {
          return { ok: false, reason: `Bridge exit gap ${Math.round(gapEnd - reachX)}px exceeds safe span` };
        }
      }
    }
    prevGround = p;
  }

  // 3. Check hazard physical clearability & ground-lane reaction spacing
  const slidePlayerTopOffset = WORLD.PLAYER_SLIDE_H * (1 - WORLD.HITBOX_SHRINK / 2);
  let prevGroundHazard: Hazard | null = null;

  for (let i = 0; i < hazards.length; i++) {
    const h = hazards[i];
    if (isOverheadHazard(h.kind)) {
      // Verify sliding player hurtbox clears worst-case lowest hazard bottom (including drone vertical bob)
      const worstBottom = h.baseY + h.h + h.bobAmp - (h.h + h.bobAmp * 2) * (WORLD.HITBOX_SHRINK / 2);
      const slideHurtboxTop = WORLD.GROUND_Y - slidePlayerTopOffset;
      if (worstBottom >= slideHurtboxTop) {
        return {
          ok: false,
          reason: `Overhead hazard ${h.kind} at x=${Math.round(h.x)} leaves insufficient slide clearance`,
        };
      }
    } else {
      // Spike / barrier height must remain comfortably jumpable with single standing jump
      if (h.h > MAX_JUMP_HEIGHT * 0.65) {
        return {
          ok: false,
          reason: `Ground hazard ${h.kind} height ${h.h}px exceeds safe single-jump height`,
        };
      }
    }

    if (h.y + h.h >= WORLD.GROUND_Y - 45) {
      if (prevGroundHazard) {
        const clearance = h.x - (prevGroundHazard.x + prevGroundHazard.w);
        const isTightSpikeCluster =
          prevGroundHazard.kind === 'spike' && h.kind === 'spike' && clearance <= 6;
        if (isTightSpikeCluster) {
          const clusterWidth = h.x + h.w - prevGroundHazard.x;
          if (clusterWidth > speed * FULL_JUMP_AIR_TIME * 0.45) {
            return { ok: false, reason: `Double spike cluster width ${Math.round(clusterWidth)}px too wide` };
          }
        } else if (clearance < minHazardReactionSpacing) {
          return {
            ok: false,
            reason: `Ground hazard spacing ${Math.round(clearance)}px is below safe reaction spacing ${minHazardReactionSpacing}px`,
          };
        }
      }
      prevGroundHazard = h;
    }
  }

  return { ok: true };
}

function shrinkBox(r: Rect, ratio: number): Rect {
  const dx = (r.w * ratio) / 2;
  const dy = (r.h * ratio) / 2;
  return {
    x: r.x + dx,
    y: r.y + dy,
    w: Math.max(2, r.w - dx * 2),
    h: Math.max(2, r.h - dy * 2),
  };
}

/**
 * Exhaustive discrete-timestep physics route verifier (used in automated tests & deep validation).
 * Simulates real gravity, jump velocity, ledge mantle, sliding, drop-through, 18%-shrunk hurtboxes,
 * worst-case drone bobbing envelope, and optional frame-by-frame dynamic acceleration (`speedStepper`).
 * Uses bit-packed numeric bucket keys and reusable local arrays to minimize GC churn.
 */
export function verifyNoShieldPhysicsRoute(
  platforms: readonly Platform[],
  hazards: readonly Hazard[],
  startX: number,
  endX: number,
  initialSpeed: number,
  dt = 1 / 60,
  speedStepper?: DynamicSpeedStepper,
): ChunkReachabilityReport {
  interface SimState {
    y: number;
    vy: number;
    grounded: boolean;
    standingPlatformId: number | null;
    standingOneWay: boolean;
    sliding: boolean;
    slideTimer: number;
    coyoteTimer: number;
    dropThroughTimer: number;
    dropThroughPlatformId: number | null;
  }

  let startPlatform: Platform | undefined;
  for (let i = 0; i < platforms.length; i++) {
    const p = platforms[i];
    if (!p.oneWay && p.x <= startX + WORLD.PLAYER_STAND_W && p.x + p.w >= startX) {
      startPlatform = p;
      break;
    }
  }
  startPlatform ??= platforms[0];
  if (!startPlatform) {
    return { ok: false, reason: 'No starting platform found for physics route verification' };
  }

  const hazardBoxes: Rect[] = new Array(hazards.length);
  for (let i = 0; i < hazards.length; i++) {
    const h = hazards[i];
    hazardBoxes[i] = shrinkBox(
      { x: h.x, y: h.baseY - h.bobAmp, w: h.w, h: h.h + h.bobAmp * 2 },
      WORLD.HITBOX_SHRINK,
    );
  }

  const localPlatforms: Platform[] = [];
  const localHazards: Rect[] = [];

  const stepState = (
    x: number,
    prev: SimState,
    action: 0 | 1 | 2, // 0 = run, 1 = jump, 2 = down
  ): SimState | null => {
    let y = prev.y;
    let vy = prev.vy;
    let grounded = prev.grounded;
    let standingPlatformId = prev.standingPlatformId;
    let standingOneWay = prev.standingOneWay;
    let sliding = prev.sliding;
    let slideTimer = prev.slideTimer;
    let coyoteTimer = prev.coyoteTimer;
    let dropThroughTimer = prev.dropThroughTimer;
    let dropThroughPlatformId = prev.dropThroughPlatformId;

    if (action === 1 && (grounded || coyoteTimer > 0)) {
      grounded = false;
      standingPlatformId = null;
      standingOneWay = false;
      coyoteTimer = 0;
      sliding = false;
      slideTimer = 0;
      vy = PHYSICS.JUMP_VELOCITY;
    } else if (action === 2) {
      if (grounded) {
        if (standingOneWay && standingPlatformId !== null) {
          dropThroughPlatformId = standingPlatformId;
          dropThroughTimer = PHYSICS.DROP_THROUGH_DURATION;
          grounded = false;
          standingPlatformId = null;
          standingOneWay = false;
          coyoteTimer = 0;
          sliding = false;
          slideTimer = 0;
          vy = PHYSICS.DROP_THROUGH_VELOCITY;
        } else {
          sliding = true;
          if (slideTimer < PHYSICS.KEYBOARD_MIN_SLIDE_DURATION) {
            slideTimer = PHYSICS.KEYBOARD_MIN_SLIDE_DURATION;
          }
        }
      } else if (vy < PHYSICS.FAST_FALL_VELOCITY) {
        vy = PHYSICS.FAST_FALL_VELOCITY;
      }
    }

    if (dropThroughTimer > 0) {
      dropThroughTimer = Math.max(0, dropThroughTimer - dt);
      if (dropThroughTimer === 0) dropThroughPlatformId = null;
    }

    if (sliding) {
      slideTimer = Math.max(0, slideTimer - dt);
      if (slideTimer <= 0 && action !== 2) {
        sliding = false;
      }
    }

    const prevY = y;
    if (!grounded) {
      vy += PHYSICS.GRAVITY * dt;
      y += vy * dt;
      coyoteTimer = Math.max(0, coyoteTimer - dt);
    }

    const w = sliding ? WORLD.PLAYER_SLIDE_W : WORLD.PLAYER_STAND_W;
    const footLeft = x + 5;
    const footRight = x + w - 5;

    if (grounded) {
      let supported = false;
      for (let i = 0; i < localPlatforms.length; i++) {
        const p = localPlatforms[i];
        if (p.id === standingPlatformId && footRight > p.x && footLeft < p.x + p.w) {
          y = p.y;
          coyoteTimer = PHYSICS.COYOTE_TIME;
          supported = true;
          break;
        }
      }
      if (!supported) {
        grounded = false;
        standingPlatformId = null;
        standingOneWay = false;
        coyoteTimer = PHYSICS.COYOTE_TIME;
        sliding = false;
        slideTimer = 0;
      }
    }

    if (!grounded && vy >= 0) {
      let landed: Platform | null = null;
      for (let i = 0; i < localPlatforms.length; i++) {
        const p = localPlatforms[i];
        if (footRight <= p.x || footLeft >= p.x + p.w) continue;
        if (p.oneWay && p.id === dropThroughPlatformId && dropThroughTimer > 0) continue;

        const crossedTop = prevY <= p.y + 4 && y >= p.y;
        const nearSolidLip =
          !p.oneWay &&
          footRight - p.x <= 30 &&
          y > p.y &&
          y <= p.y + PHYSICS.LEDGE_MANTLE_TOLERANCE;

        if (crossedTop || nearSolidLip) {
          if (!landed || p.y < landed.y) landed = p;
        }
      }
      if (landed) {
        y = landed.y;
        vy = 0;
        grounded = true;
        standingPlatformId = landed.id;
        standingOneWay = landed.oneWay;
        coyoteTimer = PHYSICS.COYOTE_TIME;
      }
    }

    if (y > WORLD.ABYSS_DEATH_Y) return null;
    if (localHazards.length > 0) {
      const h = sliding ? WORLD.PLAYER_SLIDE_H : WORLD.PLAYER_STAND_H;
      const dxH = (w * WORLD.HITBOX_SHRINK) / 2;
      const dyH = (h * WORLD.HITBOX_SHRINK) / 2;
      const hx = x + dxH;
      const hy = y - h + dyH;
      const hw = w - dxH * 2;
      const hh = h - dyH * 2;
      for (let i = 0; i < localHazards.length; i++) {
        const b = localHazards[i];
        if (hx < b.x + b.w && hx + hw > b.x && hy < b.y + b.h && hy + hh > b.y) {
          return null;
        }
      }
    }

    return {
      y,
      vy,
      grounded,
      standingPlatformId,
      standingOneWay,
      sliding,
      slideTimer,
      coyoteTimer,
      dropThroughTimer,
      dropThroughPlatformId,
    };
  };

  let frontier: SimState[] = [
    {
      y: startPlatform.y,
      vy: 0,
      grounded: true,
      standingPlatformId: startPlatform.id,
      standingOneWay: startPlatform.oneWay,
      sliding: false,
      slideTimer: 0,
      coyoteTimer: PHYSICS.COYOTE_TIME,
      dropThroughTimer: 0,
      dropThroughPlatformId: null,
    },
  ];

  const buckets = new Map<number, SimState>();
  let speed = initialSpeed;
  let x = startX;

  while (x < endX) {
    if (speedStepper) {
      speed = speedStepper(x, speed, dt);
    }
    const nextX = x + speed * dt;
    const minX = nextX - 10;
    const maxX = nextX + WORLD.PLAYER_SLIDE_W + 10;

    localPlatforms.length = 0;
    for (let i = 0; i < platforms.length; i++) {
      const p = platforms[i];
      if (p.x + p.w > minX && p.x < maxX) localPlatforms.push(p);
    }
    localHazards.length = 0;
    for (let i = 0; i < hazardBoxes.length; i++) {
      const b = hazardBoxes[i];
      if (b.x + b.w > minX && b.x < maxX) localHazards.push(b);
    }

    buckets.clear();
    for (let i = 0; i < frontier.length; i++) {
      const s = frontier[i];
      const canJump = s.grounded || s.coyoteTimer > 0;
      for (let act = 0 as 0 | 1 | 2; act <= 2; act = (act + 1) as 0 | 1 | 2) {
        if (act === 1 && !canJump) continue;
        const next = stepState(nextX, s, act);
        if (!next) continue;
        // Numeric bit-packed key (zero string allocation; fine enough for 120fps)
        const yi = (Math.round(next.y / 4) + 256) & 0x3ff;
        const vyi = (Math.round(next.vy / 24) + 512) & 0x3ff;
        const flags =
          (next.grounded ? 1 : 0) |
          (next.sliding ? 2 : 0) |
          (next.dropThroughTimer > 0 ? 4 : 0);
        const key = (yi << 14) | (vyi << 4) | flags;
        const existing = buckets.get(key);
        if (!existing || next.y < existing.y) {
          buckets.set(key, next);
        }
      }
    }

    frontier = Array.from(buckets.values());
    if (frontier.length === 0) {
      return {
        ok: false,
        reason: `No shield-free survivable route at x=${Math.round(nextX)} (speed=${Math.round(speed)}, dt=${dt.toFixed(4)})`,
      };
    }
    x = nextX;
  }

  return { ok: true };
}

/** Validates cross-chunk seam spacing and continuous real-physics solvability across adjacent chunks. */
export function validateChunkSequence(
  chunks: readonly GeneratedChunk[],
  speed: number,
  dt = 1 / 60,
  speedStepper?: DynamicSpeedStepper,
): ChunkReachabilityReport {
  if (chunks.length === 0) return { ok: true };
  const platforms: Platform[] = [];
  const hazards: Hazard[] = [];

  for (let i = 0; i < chunks.length; i++) {
    const c = chunks[i];
    if (i > 0) {
      const prevTail = extractChunkTail(chunks[i - 1]);
      const seam = validateChunkSeam(prevTail, c, speed);
      if (!seam.ok) return seam;
    }
    platforms.push(...c.platforms);
    hazards.push(...c.hazards);
  }

  return verifyNoShieldPhysicsRoute(
    platforms,
    hazards,
    chunks[0].startX,
    chunks[chunks.length - 1].endX,
    speed,
    dt,
    speedStepper,
  );
}

/**
 * Simulates real frame-by-frame acceleration (`PHYSICS.SPEED_LERP_RATE`) when leveling up
 * from `startSpeed` to `targetSpeed` at world coordinate `tierUpAtX` while traversing pre-generated chunks.
 */
export function validateDynamicAcceleratingSequence(
  chunks: readonly GeneratedChunk[],
  startSpeed: number,
  targetSpeed: number,
  tierUpAtX: number,
  dt = 1 / 60,
): ChunkReachabilityReport {
  const stepper: DynamicSpeedStepper = (x, curSpeed, stepDt) => {
    if (x < tierUpAtX || curSpeed >= targetSpeed) return curSpeed;
    return Math.min(targetSpeed, curSpeed + PHYSICS.SPEED_LERP_RATE * stepDt);
  };
  return validateChunkSequence(chunks, startSpeed, dt, stepper);
}

export class ChunkGenerator {
  private nextId = 1;
  private lastPattern = '';
  private lastTail: ChunkTailState | null = null;

  public reset(): void {
    this.nextId = 1;
    this.lastPattern = '';
    this.lastTail = null;
  }

  private uid(): number {
    return this.nextId++;
  }

  private addGround(platforms: Platform[], x: number, w: number): void {
    platforms.push({
      id: this.uid(),
      x,
      y: WORLD.GROUND_Y,
      w,
      h: WORLD.GROUND_THICKNESS,
      oneWay: false,
      tier: 0,
    });
  }

  private addRail(platforms: Platform[], x: number, w: number, tier: 1 | 2): void {
    platforms.push({
      id: this.uid(),
      x,
      y: tier === 1 ? WORLD.TIER1_Y : WORLD.TIER2_Y,
      w,
      h: WORLD.RAIL_THICKNESS,
      oneWay: true,
      tier,
    });
  }

  private addSpike(hazards: Hazard[], x: number, surfaceY: number, tall = false): void {
    const w = tall ? 28 : 26;
    const h = tall ? 48 : 34;
    hazards.push({
      id: this.uid(),
      kind: 'spike',
      x,
      y: surfaceY - h,
      w,
      h,
      baseY: surfaceY - h,
      bobAmp: 0,
      bobPhase: 0,
    });
  }

  private addBarrier(hazards: Hazard[], x: number, surfaceY: number, w = 42, h = 42): void {
    hazards.push({
      id: this.uid(),
      kind: 'barrier',
      x,
      y: surfaceY - h,
      w,
      h,
      baseY: surfaceY - h,
      bobAmp: 0,
      bobPhase: 0,
    });
  }

  private addLowLaser(hazards: Hazard[], x: number, surfaceY: number, w: number): void {
    // Bottom edge sits 36px above surface: standing player (52px) hits, sliding player (26px) glides cleanly under.
    const h = 30;
    const y = surfaceY - 36 - h;
    hazards.push({
      id: this.uid(),
      kind: 'laser_low',
      x,
      y,
      w,
      h,
      baseY: y,
      bobAmp: 0,
      bobPhase: 0,
    });
  }

  private addDrone(
    hazards: Hazard[],
    x: number,
    surfaceY: number,
    heightOffset: number,
    rng: () => number,
  ): void {
    const w = 42;
    const h = 24;
    const y = surfaceY - heightOffset - h;
    hazards.push({
      id: this.uid(),
      kind: 'drone',
      x,
      y,
      w,
      h,
      baseY: y,
      bobAmp: 4,
      bobPhase: rng() * Math.PI * 2,
    });
  }

  private addSaw(hazards: Hazard[], x: number, surfaceY: number): void {
    const w = 46;
    const h = 30;
    hazards.push({
      id: this.uid(),
      kind: 'saw',
      x,
      y: surfaceY - h,
      w,
      h,
      baseY: surfaceY - h,
      bobAmp: 0,
      bobPhase: 0,
    });
  }

  private addFlameVent(hazards: Hazard[], x: number, surfaceY: number): void {
    const w = 36;
    const h = 48;
    hazards.push({
      id: this.uid(),
      kind: 'flame_vent',
      x,
      y: surfaceY - h,
      w,
      h,
      baseY: surfaceY - h,
      bobAmp: 0,
      bobPhase: 0,
    });
  }

  private addTesla(hazards: Hazard[], x: number, surfaceY: number, w = 66): void {
    const h = 24;
    const y = surfaceY - 36 - h;
    hazards.push({
      id: this.uid(),
      kind: 'tesla',
      x,
      y,
      w,
      h,
      baseY: y,
      bobAmp: 0,
      bobPhase: 0,
    });
  }

  private addPendulum(
    hazards: Hazard[],
    x: number,
    surfaceY: number,
    rng: () => number,
    w = 38,
  ): void {
    const h = 32;
    // 36px base clearance (33px at lowest bob) guarantees standing hits at any phase while sliding clears safely.
    const y = surfaceY - 36 - h;
    hazards.push({
      id: this.uid(),
      kind: 'pendulum',
      x,
      y,
      w,
      h,
      baseY: y,
      bobAmp: 3,
      bobPhase: rng() * Math.PI * 2,
    });
  }

  private addOrbLine(orbs: EnergyOrb[], startX: number, y: number, count: number, spacing = 38): void {
    for (let i = 0; i < count; i++) {
      orbs.push({
        id: this.uid(),
        x: startX + i * spacing,
        y,
        radius: 9,
        collected: false,
      });
    }
  }

  private addOrbArc(
    orbs: EnergyOrb[],
    startX: number,
    endX: number,
    baseY: number,
    peakHeight: number,
    count = 5,
  ): void {
    for (let i = 0; i < count; i++) {
      const t = count === 1 ? 0.5 : i / (count - 1);
      const x = startX + (endX - startX) * t;
      const arc = 4 * t * (1 - t);
      const y = baseY - arc * peakHeight;
      orbs.push({
        id: this.uid(),
        x,
        y,
        radius: 9,
        collected: false,
      });
    }
  }

  /** Generous starting runway with warm-up orbs so the player eases into the flow. */
  public createStartChunk(): GeneratedChunk {
    const platforms: Platform[] = [];
    const orbs: EnergyOrb[] = [];
    const startX = -120;
    const length = 820;
    this.addGround(platforms, startX, length);
    this.addOrbLine(orbs, 380, WORLD.GROUND_Y - 26, 5, 42);
    const chunk: GeneratedChunk = {
      name: 'start_runway',
      startX,
      endX: startX + length,
      platforms,
      hazards: [],
      orbs,
    };
    this.lastTail = extractChunkTail(chunk);
    return chunk;
  }

  /** Guaranteed-passable fallback chunk with generous flat runway and a single well-spaced low spike. */
  public createSafeFallbackChunk(
    startX: number,
    speed: number,
    difficultyIndex = 0,
    prevTail: ChunkTailState | null = null,
  ): GeneratedChunk {
    const platforms: Platform[] = [];
    const hazards: Hazard[] = [];
    const orbs: EnergyOrb[] = [];
    const nextSpeed = nextTierSpeedForIndex(difficultyIndex);
    const runway = minRunwayForSpeed(speed, difficultyIndex);
    let spikeX = startX + runway;

    // Respect previous chunk's seam clearance if provided
    if (prevTail) {
      const spacingSpeed = Math.max(speed, nextSpeed);
      if (prevTail.lastHazardEndX !== -Infinity) {
        const minX = prevTail.lastHazardEndX + minSeamClearance(spacingSpeed, prevTail.lastHazardKind) + 12;
        if (spikeX < minX) spikeX = minX;
      }
      if (prevTail.lastGapEndX !== -Infinity) {
        const minX = prevTail.lastGapEndX + minSeamClearance(spacingSpeed, 'gap') + 12;
        if (spikeX < minX) spikeX = minX;
      }
    }

    const totalW = spikeX - startX + runway * 1.15 + 30;
    this.addGround(platforms, startX, totalW);
    this.addSpike(hazards, spikeX, WORLD.GROUND_Y, false);
    this.addOrbArc(orbs, spikeX - 42, spikeX + 68, WORLD.GROUND_Y - 24, 60, 5);
    return { name: 'safe_fallback', startX, endX: startX + totalW, platforms, hazards, orbs };
  }

  public generateNext(
    startX: number,
    score: number,
    speed: number,
    difficultyIndex = 0,
    rng: () => number = Math.random,
  ): GeneratedChunk {
    // Only apply previous tail seam check if caller is generating contiguously from previous endX.
    const activePrevTail =
      this.lastTail && Math.abs(this.lastTail.endX - startX) <= 2 ? this.lastTail : null;

    let candidates: readonly string[];
    if (difficultyIndex <= 0) {
      candidates =
        score >= 70
          ? [
              'warmup_hurdles',
              'slide_gate_run',
              'rail_choice',
              'abyss_hop',
            ]
          : [
              'warmup_hurdles',
              'slide_gate_run',
              'rail_choice',
            ];
    } else if (difficultyIndex === 1) {
      candidates = [
        'warmup_hurdles',
        'slide_gate_run',
        'rail_choice',
        'abyss_hop',
        'sky_bridge_over_abyss',
        'double_tier_climb',
        'twin_saw_gate',
        'sawmill_rush',
        'tesla_torrent',
      ];
    } else if (difficultyIndex === 2) {
      candidates = [
        'slide_gate_run',
        'rail_choice',
        'abyss_hop',
        'sky_bridge_over_abyss',
        'double_tier_climb',
        'drone_gauntlet',
        'drop_dive_combo',
        'twin_saw_gate',
        'sawmill_rush',
        'tesla_torrent',
        'reactor_bypass',
      ];
    } else {
      candidates = [
        'abyss_hop',
        'sky_bridge_over_abyss',
        'double_tier_climb',
        'drone_gauntlet',
        'drop_dive_combo',
        'rail_choice',
        'twin_saw_gate',
        'sawmill_rush',
        'tesla_torrent',
        'reactor_bypass',
      ];
    }

    // Pick without allocating a filtered copy
    let pickIdx = Math.floor(rng() * candidates.length);
    if (candidates.length > 1 && candidates[pickIdx] === this.lastPattern) {
      pickIdx = (pickIdx + 1) % candidates.length;
    }
    const chosen = candidates[pickIdx];
    this.lastPattern = chosen;

    const nextSpeed = nextTierSpeedForIndex(difficultyIndex);
    const chunk = this.buildPattern(chosen, startX, speed, difficultyIndex, rng);
    const reachCheck = validateChunkReachability(chunk, speed, nextSpeed);
    const seamCheck = reachCheck.ok
      ? validateChunkSeam(activePrevTail, chunk, speed, nextSpeed)
      : reachCheck;

    const result =
      reachCheck.ok && seamCheck.ok
        ? chunk
        : this.createSafeFallbackChunk(startX, speed, difficultyIndex, activePrevTail);

    this.lastTail = extractChunkTail(result);
    return result;
  }

  public buildNamedPattern(
    name: string,
    startX: number,
    speed: number,
    difficultyIndex = 0,
    rng: () => number = Math.random,
  ): GeneratedChunk {
    return this.buildPattern(name, startX, speed, difficultyIndex, rng);
  }

  private buildPattern(
    name: string,
    startX: number,
    speed: number,
    difficultyIndex: number,
    rng: () => number,
  ): GeneratedChunk {
    const platforms: Platform[] = [];
    const hazards: Hazard[] = [];
    const orbs: EnergyOrb[] = [];
    const runway = minRunwayForSpeed(speed, difficultyIndex);
    const safeGap = maxSafeGapForSpeed(speed);
    const slideW = Math.min(122, Math.max(76, Math.round(speed * 0.23)));
    const exitRunway = Math.max(
      runway * 1.05,
      minSeamClearance(nextTierSpeedForIndex(difficultyIndex), 'spike'),
    );

    switch (name) {
      case 'warmup_hurdles': {
        const h1 = startX + runway * 0.95;
        const h2 = h1 + runway * 1.25;
        const totalW = h2 - startX + runway * 1.05;
        this.addGround(platforms, startX, totalW);

        this.addSpike(hazards, h1, WORLD.GROUND_Y, false);
        this.addOrbArc(orbs, h1 - 44, h1 + 70, WORLD.GROUND_Y - 24, 62, 5);

        this.addSpike(hazards, h2, WORLD.GROUND_Y, rng() > 0.55);
        if (speed >= 360 && rng() > 0.5) {
          this.addSpike(hazards, h2 + 26, WORLD.GROUND_Y, false);
        }
        return { name, startX, endX: startX + totalW, platforms, hazards, orbs };
      }

      case 'slide_gate_run': {
        const gateX = startX + runway * 0.95;
        const spikeX = gateX + slideW + runway * 1.15;
        const totalW = spikeX - startX + runway * 1.05;
        this.addGround(platforms, startX, totalW);

        this.addLowLaser(hazards, gateX, WORLD.GROUND_Y, slideW);
        this.addOrbLine(orbs, gateX - 8, WORLD.GROUND_Y - 18, 4, Math.max(28, Math.floor((slideW + 10) / 4)));

        this.addSpike(hazards, spikeX, WORLD.GROUND_Y, false);
        this.addOrbArc(orbs, spikeX - 38, spikeX + 64, WORLD.GROUND_Y - 24, 58, 3);
        return { name, startX, endX: startX + totalW, platforms, hazards, orbs };
      }

      case 'rail_choice': {
        const railX = startX + runway * 0.95;
        const railW = Math.max(runway + slideW + 120, Math.round(speed * 1.1));
        const totalW = railX - startX + railW + runway * 0.95;
        this.addGround(platforms, startX, totalW);

        this.addRail(platforms, railX, railW, 1);
        this.addOrbArc(orbs, railX - 78, railX + 16, WORLD.GROUND_Y - 26, 84, 3);
        this.addOrbLine(orbs, railX + 46, WORLD.TIER1_Y - 24, 5, Math.max(40, Math.floor((railW - 92) / 5)));

        const barrierX = railX + 24;
        this.addBarrier(hazards, barrierX, WORLD.GROUND_Y, 42, 42);
        const laserX = barrierX + 42 + runway;
        if (laserX + slideW < railX + railW) {
          this.addLowLaser(hazards, laserX, WORLD.GROUND_Y, slideW);
        }

        return { name, startX, endX: startX + totalW, platforms, hazards, orbs };
      }

      case 'abyss_hop': {
        const gapW = Math.round(safeGap * (0.72 + rng() * 0.14));
        const seg1W = runway * 0.95;
        const landingX = startX + seg1W + gapW;
        const postSpikeX = landingX + runway * 1.1;
        const seg2W = postSpikeX - landingX + runway * 1.0;
        this.addGround(platforms, startX, seg1W);
        this.addGround(platforms, landingX, seg2W);

        this.addOrbArc(
          orbs,
          startX + seg1W - 20,
          landingX + 20,
          WORLD.GROUND_Y - 26,
          70,
          5,
        );
        this.addSpike(hazards, postSpikeX, WORLD.GROUND_Y, false);

        return { name, startX, endX: landingX + seg2W, platforms, hazards, orbs };
      }

      case 'sky_bridge_over_abyss': {
        const seg1W = runway * 0.95;
        const entryGap = Math.round(safeGap * 0.52);
        const bridgeW = Math.max(250, Math.round(speed * 0.72));
        const exitGap = Math.round(safeGap * 0.58);
        const seg2W = runway * 1.95;

        const bridgeX = startX + seg1W + entryGap;
        const seg2X = bridgeX + bridgeW + exitGap;

        this.addGround(platforms, startX, seg1W);
        this.addRail(platforms, bridgeX, bridgeW, 1);
        this.addGround(platforms, seg2X, seg2W);

        this.addOrbArc(orbs, startX + seg1W - 22, bridgeX + 12, WORLD.GROUND_Y - 24, 90, 3);
        this.addOrbLine(orbs, bridgeX + 40, WORLD.TIER1_Y - 24, 4, Math.floor((bridgeW - 80) / 4));

        if (rng() > 0.45) {
          this.addSpike(hazards, seg2X + runway * 1.0, WORLD.GROUND_Y, false);
        }

        return { name, startX, endX: seg2X + seg2W, platforms, hazards, orbs };
      }

      case 'double_tier_climb': {
        const tier1W = Math.max(220, Math.round(speed * 0.62));
        const tier2W = Math.max(260, Math.round(speed * 0.72));
        const rail1X = startX + runway * 0.9;
        const rail2X = rail1X + tier1W * 0.64;
        const totalW = rail2X - startX + tier2W + runway * 1.0;
        this.addGround(platforms, startX, totalW);

        this.addRail(platforms, rail1X, tier1W, 1);
        this.addRail(platforms, rail2X, tier2W, 2);

        this.addOrbArc(orbs, rail1X - 68, rail1X + 16, WORLD.GROUND_Y - 24, 82, 3);
        this.addOrbArc(orbs, rail2X - 62, rail2X + 14, WORLD.TIER1_Y - 24, 82, 3);
        this.addOrbLine(orbs, rail2X + 36, WORLD.TIER2_Y - 24, 5, Math.max(38, Math.floor((tier2W - 72) / 5)));

        const groundBarrierX = rail1X + 28;
        this.addBarrier(hazards, groundBarrierX, WORLD.GROUND_Y, 42, 44);
        const groundLaserX = groundBarrierX + 42 + runway;
        if (groundLaserX + slideW < startX + totalW - runway * 0.85) {
          this.addLowLaser(hazards, groundLaserX, WORLD.GROUND_Y, slideW);
        }
        return { name, startX, endX: startX + totalW, platforms, hazards, orbs };
      }

      case 'drone_gauntlet': {
        const d1X = startX + runway * 0.95;
        const railX = d1X + runway * 0.85;
        const railW = Math.max(220, Math.round(speed * 0.6));
        const d2X = Math.max(d1X + 42 + runway * 1.05, railX + railW * 0.35);
        const totalW = Math.max(railX + railW, d2X + 42) - startX + runway * 1.0;
        this.addGround(platforms, startX, totalW);

        this.addDrone(hazards, d1X, WORLD.GROUND_Y, 36, rng);
        this.addOrbLine(orbs, d1X - 16, WORLD.GROUND_Y - 18, 3, 34);

        this.addRail(platforms, railX, railW, 1);
        this.addDrone(hazards, d2X, WORLD.GROUND_Y, 38, rng);
        this.addOrbLine(orbs, railX + 38, WORLD.TIER1_Y - 24, 4, Math.max(36, Math.floor((railW - 76) / 4)));

        return { name, startX, endX: startX + totalW, platforms, hazards, orbs };
      }

      case 'drop_dive_combo': {
        const railX = startX + runway * 0.95;
        const railW = Math.max(310, Math.round(speed * 0.85));
        const totalW = railX - startX + railW + runway * 1.0;
        this.addGround(platforms, startX, totalW);

        this.addRail(platforms, railX, railW, 1);

        this.addOrbLine(orbs, railX + 26, WORLD.TIER1_Y - 24, 3, 36);
        const railBlockerX = railX + railW * 0.58;
        this.addBarrier(hazards, railBlockerX, WORLD.TIER1_Y, 38, 46);

        const diveStartX = railBlockerX - 72;
        orbs.push({ id: this.uid(), x: diveStartX, y: WORLD.TIER1_Y + 26, radius: 9, collected: false });
        orbs.push({ id: this.uid(), x: diveStartX + 38, y: WORLD.GROUND_Y - 38, radius: 9, collected: false });
        this.addOrbLine(orbs, diveStartX + 78, WORLD.GROUND_Y - 22, 4, 40);

        return { name, startX, endX: startX + totalW, platforms, hazards, orbs };
      }

      case 'twin_saw_gate': {
        const firstX = startX + runway * 0.95;
        const secondX = firstX + runway * 1.3;
        const totalW = secondX + 46 - startX + exitRunway;
        this.addGround(platforms, startX, totalW);

        this.addSaw(hazards, firstX, WORLD.GROUND_Y);
        this.addOrbArc(orbs, firstX - 44, firstX + 70, WORLD.GROUND_Y - 24, 62, 5);
        this.addSaw(hazards, secondX, WORLD.GROUND_Y);
        this.addOrbArc(orbs, secondX - 44, secondX + 70, WORLD.GROUND_Y - 24, 62, 5);
        return { name, startX, endX: startX + totalW, platforms, hazards, orbs };
      }

      case 'sawmill_rush': {
        const sawX = startX + runway * 0.95;
        const ventX = sawX + runway * 1.3;
        const totalW = ventX + 36 - startX + exitRunway;
        this.addGround(platforms, startX, totalW);

        this.addSaw(hazards, sawX, WORLD.GROUND_Y);
        this.addOrbArc(orbs, sawX - 44, sawX + 70, WORLD.GROUND_Y - 24, 62, 5);
        this.addFlameVent(hazards, ventX, WORLD.GROUND_Y);
        this.addOrbArc(orbs, ventX - 42, ventX + 74, WORLD.GROUND_Y - 24, 72, 5);
        return { name, startX, endX: startX + totalW, platforms, hazards, orbs };
      }

      case 'tesla_torrent': {
        const teslaX = startX + runway * 0.95;
        const pendulumX = teslaX + 66 + runway * 1.2;
        const totalW = pendulumX + 38 - startX + exitRunway;
        this.addGround(platforms, startX, totalW);

        this.addTesla(hazards, teslaX, WORLD.GROUND_Y);
        this.addOrbLine(orbs, teslaX - 8, WORLD.GROUND_Y - 18, 4, 28);
        this.addPendulum(hazards, pendulumX, WORLD.GROUND_Y, rng);
        this.addOrbLine(orbs, pendulumX - 8, WORLD.GROUND_Y - 18, 3, 34);
        return { name, startX, endX: startX + totalW, platforms, hazards, orbs };
      }

      case 'reactor_bypass': {
        const railX = startX + runway * 0.95;
        const railW = Math.max(runway + slideW + 120, Math.round(speed * 1.1));
        const railEndX = railX + railW;
        // The rail only bypasses the flame vent. Leave a full landing/reaction
        // lane after stepping off the rail before requiring a pendulum slide.
        const pendulumGap = Math.max(
          runway,
          minSeamClearance(nextTierSpeedForIndex(difficultyIndex), 'pendulum'),
        );
        const pendulumX = railEndX + pendulumGap;
        const totalW = pendulumX + 38 - startX + exitRunway;
        this.addGround(platforms, startX, totalW);
        this.addRail(platforms, railX, railW, 1);

        this.addOrbArc(orbs, railX - 78, railX + 16, WORLD.GROUND_Y - 26, 84, 3);
        this.addOrbLine(orbs, railX + 46, WORLD.TIER1_Y - 24, 5, Math.max(40, Math.floor((railW - 92) / 4)));
        // Dropping guide orbs follow the natural step-off free-fall arc from TIER1_Y to GROUND_Y.
        const stepOffCenterX = railEndX + WORLD.PLAYER_STAND_W / 2 - 5;
        const dropTime = Math.sqrt((WORLD.GROUND_Y - WORLD.TIER1_Y) / (0.5 * PHYSICS.GRAVITY));
        for (const frac of [0.45, 0.82]) {
          const t = dropTime * frac;
          const orbX = Math.round(stepOffCenterX + speed * t);
          const orbY = Math.round(WORLD.TIER1_Y + 0.5 * PHYSICS.GRAVITY * t * t - WORLD.PLAYER_STAND_H / 2);
          orbs.push({ id: this.uid(), x: orbX, y: orbY, radius: 9, collected: false });
        }

        const ventX = railX + 30;
        this.addFlameVent(hazards, ventX, WORLD.GROUND_Y);
        this.addPendulum(hazards, pendulumX, WORLD.GROUND_Y, rng);
        this.addOrbLine(orbs, pendulumX - 8, WORLD.GROUND_Y - 18, 3, 30);
        return { name, startX, endX: startX + totalW, platforms, hazards, orbs };
      }

      default:
        return this.createSafeFallbackChunk(startX, speed, difficultyIndex);
    }
  }
}
