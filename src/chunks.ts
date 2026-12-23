import { PHYSICS, THEMES, WORLD, type EnergyOrb, type Hazard, type Platform } from './types.ts';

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

/** Max single-jump height derived from physics constants. */
export const MAX_JUMP_HEIGHT = (PHYSICS.JUMP_VELOCITY * PHYSICS.JUMP_VELOCITY) / (2 * PHYSICS.GRAVITY);

/** Total flat-ground airtime for a full jump. */
export const FULL_JUMP_AIR_TIME = (-2 * PHYSICS.JUMP_VELOCITY) / PHYSICS.GRAVITY;

/** Conservative safe horizontal gap width jumpable cleanly at a given speed. */
export function maxSafeGapForSpeed(speed: number): number {
  return Math.min(215, Math.max(84, Math.floor(speed * 0.35)));
}

/** Minimum reaction + recovery runway length between sequential actions, tightened cleanly by tier paceFactor. */
export function minRunwayForSpeed(speed: number, difficultyIndex = 0): number {
  const tier = THEMES[Math.max(0, Math.min(THEMES.length - 1, difficultyIndex))];
  // Always stays safely above FULL_JUMP_AIR_TIME (~0.628s) so players never land directly onto the next hazard.
  const seconds = Math.max(0.65, 0.77 * tier.paceFactor);
  return Math.max(205, Math.round(speed * seconds));
}

/**
 * Validates that a generated chunk has:
 * 1) No unreachable floating rails
 * 2) No unjumpable abyss gaps
 * 3) Adequate reaction spacing between consecutive ground hazards (never land directly onto a spike)
 */
export function validateChunkReachability(chunk: GeneratedChunk, speed: number): ChunkReachabilityReport {
  const maxGap = speed * FULL_JUMP_AIR_TIME * 0.76;
  const maxStepUp = MAX_JUMP_HEIGHT * 0.82;
  // Consecutive ground-lane hazards must stay at least ~0.63s apart (full jump airtime) so every obstacle is reactable.
  const minHazardReactionSpacing = Math.max(185, Math.round(speed * 0.63));

  // 1. Check that every floating platform is reachable from some lower or equal platform before it.
  const sorted = [...chunk.platforms].sort((a, b) => a.x - b.x);
  for (let i = 0; i < sorted.length; i++) {
    const p = sorted[i];
    if (p.tier === 0) continue;
    const hasSupportBefore = sorted.some((other) => {
      if (other.id === p.id) return false;
      const heightRise = other.y - p.y;
      if (heightRise > maxStepUp) return false;
      const horizontalGap = p.x - (other.x + other.w);
      return horizontalGap <= maxGap && other.x < p.x;
    });
    if (!hasSupportBefore) {
      return { ok: false, reason: `Floating rail tier ${p.tier} at x=${p.x} lacks reachable approach` };
    }
  }

  // 2. Check consecutive ground gaps: any gap wider than maxGap must be bridged by a floating rail.
  const grounds = sorted.filter((p) => !p.oneWay);
  for (let i = 0; i < grounds.length - 1; i++) {
    const left = grounds[i];
    const right = grounds[i + 1];
    const gapStart = left.x + left.w;
    const gapEnd = right.x;
    const gapWidth = gapEnd - gapStart;
    if (gapWidth <= maxGap) continue;

    const bridges = sorted
      .filter((p) => p.oneWay && p.x + p.w > gapStart && p.x < gapEnd)
      .sort((a, b) => a.x - b.x);

    if (bridges.length === 0) {
      return { ok: false, reason: `Unbridged gap of ${gapWidth}px exceeds safe span ${Math.round(maxGap)}px` };
    }

    let reachX = gapStart;
    for (const bridge of bridges) {
      if (bridge.x - reachX > maxGap) {
        return { ok: false, reason: `Bridge entry gap ${bridge.x - reachX}px exceeds safe span` };
      }
      reachX = Math.max(reachX, bridge.x + bridge.w);
    }
    if (gapEnd - reachX > maxGap) {
      return { ok: false, reason: `Bridge exit gap ${gapEnd - reachX}px exceeds safe span` };
    }
  }

  // 3. Check ground-lane hazard spacing (ignore intentional tight double-spike cluster width <= 40px).
  const groundHazards = chunk.hazards
    .filter((h) => h.y + h.h >= WORLD.GROUND_Y - 45)
    .sort((a, b) => a.x - b.x);
  for (let i = 0; i < groundHazards.length - 1; i++) {
    const prev = groundHazards[i];
    const next = groundHazards[i + 1];
    const clearance = next.x - (prev.x + prev.w);
    const isTightSpikeCluster = prev.kind === 'spike' && next.kind === 'spike' && clearance <= 6;
    if (!isTightSpikeCluster && clearance < minHazardReactionSpacing) {
      return {
        ok: false,
        reason: `Ground hazard spacing ${Math.round(clearance)}px is below safe reaction spacing ${minHazardReactionSpacing}px`,
      };
    }
  }

  return { ok: true };
}

export class ChunkGenerator {
  private nextId = 1;
  private lastPattern = '';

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

  private addDrone(hazards: Hazard[], x: number, surfaceY: number, heightOffset: number): void {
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
      bobPhase: Math.random() * Math.PI * 2,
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
    return {
      name: 'start_runway',
      startX,
      endX: startX + length,
      platforms,
      hazards: [],
      orbs,
    };
  }

  public generateNext(
    startX: number,
    score: number,
    speed: number,
    difficultyIndex = 0,
    rng: () => number = Math.random,
  ): GeneratedChunk {
    // Pattern pools escalate directly with the color-coded difficulty tier (LV.1 -> LV.4)
    let candidates: string[];
    if (difficultyIndex <= 0) {
      candidates = ['warmup_hurdles', 'slide_gate_run', 'rail_choice'];
      if (score >= 70) candidates.push('abyss_hop');
    } else if (difficultyIndex === 1) {
      candidates = ['warmup_hurdles', 'slide_gate_run', 'rail_choice', 'abyss_hop', 'sky_bridge_over_abyss', 'double_tier_climb'];
    } else if (difficultyIndex === 2) {
      candidates = ['slide_gate_run', 'rail_choice', 'abyss_hop', 'sky_bridge_over_abyss', 'double_tier_climb', 'drone_gauntlet', 'drop_dive_combo'];
    } else {
      // LV.4 CRIMSON APEX: drop easy warmup patterns, keep intense high-tempo combos
      candidates = ['abyss_hop', 'sky_bridge_over_abyss', 'double_tier_climb', 'drone_gauntlet', 'drop_dive_combo', 'rail_choice'];
    }

    const filtered = candidates.filter((p) => p !== this.lastPattern);
    const pool = filtered.length > 0 ? filtered : candidates;
    const chosen = pool[Math.floor(rng() * pool.length)];
    this.lastPattern = chosen;

    const chunk = this.buildPattern(chosen, startX, speed, difficultyIndex, rng);
    const check = validateChunkReachability(chunk, speed);
    if (!check.ok) {
      return this.buildPattern('warmup_hurdles', startX, speed, difficultyIndex, rng);
    }
    return chunk;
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
    const slideW = Math.min(126, Math.max(78, Math.round(speed * 0.24)));

    switch (name) {
      case 'warmup_hurdles': {
        const h1 = startX + runway * 0.9;
        const h2 = h1 + runway * 1.25;
        const totalW = h2 - startX + runway;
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
        const gateX = startX + runway * 0.9;
        const spikeX = gateX + slideW + runway * 1.15;
        const totalW = spikeX - startX + runway;
        this.addGround(platforms, startX, totalW);

        this.addLowLaser(hazards, gateX, WORLD.GROUND_Y, slideW);
        this.addOrbLine(orbs, gateX - 8, WORLD.GROUND_Y - 18, 4, Math.max(28, Math.floor((slideW + 10) / 4)));

        this.addSpike(hazards, spikeX, WORLD.GROUND_Y, false);
        this.addOrbArc(orbs, spikeX - 38, spikeX + 64, WORLD.GROUND_Y - 24, 58, 3);
        return { name, startX, endX: startX + totalW, platforms, hazards, orbs };
      }

      case 'rail_choice': {
        const railX = startX + runway * 0.95;
        // Rail spans wide enough so lower hazards have full reaction spacing between them too.
        const railW = Math.max(runway + slideW + 110, Math.round(speed * 1.1));
        const totalW = railX - startX + railW + runway * 0.85;
        this.addGround(platforms, startX, totalW);

        this.addRail(platforms, railX, railW, 1);
        this.addOrbArc(orbs, railX - 78, railX + 16, WORLD.GROUND_Y - 26, 84, 3);
        this.addOrbLine(orbs, railX + 46, WORLD.TIER1_Y - 24, 5, Math.max(40, Math.floor((railW - 92) / 5)));

        // Lower route stays cleanly playable with generous spacing between barrier and laser
        const barrierX = railX + 24;
        this.addBarrier(hazards, barrierX, WORLD.GROUND_Y, 42, 42);
        const laserX = barrierX + 42 + runway;
        if (laserX + slideW < railX + railW) {
          this.addLowLaser(hazards, laserX, WORLD.GROUND_Y, slideW);
        }

        return { name, startX, endX: startX + totalW, platforms, hazards, orbs };
      }

      case 'abyss_hop': {
        const gapW = Math.round(safeGap * (0.72 + rng() * 0.16));
        const seg1W = runway * 0.9;
        const landingX = startX + seg1W + gapW;
        const postSpikeX = landingX + runway * 1.05;
        const seg2W = postSpikeX - landingX + runway * 0.95;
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
        const seg1W = runway * 0.9;
        const entryGap = Math.round(safeGap * 0.54);
        const bridgeW = Math.max(250, Math.round(speed * 0.72));
        const exitGap = Math.round(safeGap * 0.62);
        const seg2W = runway * 1.45;

        const bridgeX = startX + seg1W + entryGap;
        const seg2X = bridgeX + bridgeW + exitGap;

        this.addGround(platforms, startX, seg1W);
        this.addRail(platforms, bridgeX, bridgeW, 1);
        this.addGround(platforms, seg2X, seg2W);

        this.addOrbArc(orbs, startX + seg1W - 22, bridgeX + 12, WORLD.GROUND_Y - 24, 90, 3);
        this.addOrbLine(orbs, bridgeX + 40, WORLD.TIER1_Y - 24, 4, Math.floor((bridgeW - 80) / 4));

        if (rng() > 0.45) {
          this.addSpike(hazards, seg2X + runway * 0.95, WORLD.GROUND_Y, false);
        }

        return { name, startX, endX: seg2X + seg2W, platforms, hazards, orbs };
      }

      case 'double_tier_climb': {
        const tier1W = Math.max(220, Math.round(speed * 0.62));
        const tier2W = Math.max(260, Math.round(speed * 0.72));
        const rail1X = startX + runway * 0.85;
        const rail2X = rail1X + tier1W * 0.64;
        const totalW = rail2X - startX + tier2W + runway * 0.95;
        this.addGround(platforms, startX, totalW);

        this.addRail(platforms, rail1X, tier1W, 1);
        this.addRail(platforms, rail2X, tier2W, 2);

        this.addOrbArc(orbs, rail1X - 68, rail1X + 16, WORLD.GROUND_Y - 24, 82, 3);
        this.addOrbArc(orbs, rail2X - 62, rail2X + 14, WORLD.TIER1_Y - 24, 82, 3);
        this.addOrbLine(orbs, rail2X + 36, WORLD.TIER2_Y - 24, 5, Math.max(38, Math.floor((tier2W - 72) / 5)));

        const groundBarrierX = rail1X + 28;
        this.addBarrier(hazards, groundBarrierX, WORLD.GROUND_Y, 42, 44);
        const groundLaserX = groundBarrierX + 42 + runway;
        if (groundLaserX + slideW < startX + totalW - runway * 0.65) {
          this.addLowLaser(hazards, groundLaserX, WORLD.GROUND_Y, slideW);
        }
        return { name, startX, endX: startX + totalW, platforms, hazards, orbs };
      }

      case 'drone_gauntlet': {
        const d1X = startX + runway * 0.95;
        const railX = d1X + runway * 0.85;
        const railW = Math.max(220, Math.round(speed * 0.6));
        const d2X = Math.max(d1X + 42 + runway * 1.05, railX + railW * 0.35);
        const totalW = Math.max(railX + railW, d2X + 60) - startX + runway * 0.95;
        this.addGround(platforms, startX, totalW);

        this.addDrone(hazards, d1X, WORLD.GROUND_Y, 36);
        this.addOrbLine(orbs, d1X - 16, WORLD.GROUND_Y - 18, 3, 34);

        this.addRail(platforms, railX, railW, 1);
        this.addDrone(hazards, d2X, WORLD.GROUND_Y, 38);
        this.addOrbLine(orbs, railX + 38, WORLD.TIER1_Y - 24, 4, Math.max(36, Math.floor((railW - 76) / 4)));

        return { name, startX, endX: startX + totalW, platforms, hazards, orbs };
      }

      case 'drop_dive_combo': {
        const railX = startX + runway * 0.9;
        const railW = Math.max(310, Math.round(speed * 0.85));
        const totalW = railX - startX + railW + runway;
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

      default:
        return this.buildPattern('warmup_hurdles', startX, speed, difficultyIndex, rng);
    }
  }
}
