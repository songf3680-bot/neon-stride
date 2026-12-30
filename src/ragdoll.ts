import {
  PHYSICS,
  RIFT,
  WORLD,
  type Dimension,
  type GravityDir,
  type Hazard,
  type Platform,
  type Rect,
} from './types.ts';
import { isEntityActiveInDimension } from './riftChunks.ts';

export interface RagdollNode {
  x: number;
  y: number;
  oldX: number;
  oldY: number;
}

export interface RagdollStick {
  a: number;
  b: number;
  length: number;
}

export interface RagdollBody {
  /** 0: head, 1: neck, 2: hip, 3: handL, 4: handR, 5: footL, 6: footR */
  nodes: RagdollNode[];
  sticks: RagdollStick[];
  age: number;
  maxAge: number;
  gravityDir: GravityDir;
}

function makeNode(x: number, y: number, vx: number, vy: number): RagdollNode {
  // Store initial velocity via Verlet previous position (assuming 1/60s nominal step)
  const step = 1 / 60;
  return {
    x,
    y,
    oldX: x - vx * step,
    oldY: y - vy * step,
  };
}

function dist(a: RagdollNode, b: RagdollNode): number {
  return Math.hypot(b.x - a.x, b.y - a.y);
}

/**
 * Spawns an articulated 7-node Verlet ragdoll from the player's visual rect at impact.
 * Overhead hits whip the upper body backward; low ground hits trip the legs forward.
 */
export function createRagdollFromPlayer(
  box: Rect,
  sliding: boolean,
  runSpeed: number,
  hazard?: Hazard | null,
  gravityDir: GravityDir = 1,
): RagdollBody {
  const cx = box.x + box.w * 0.5;
  const bottomY = box.y + box.h;
  const topY = box.y;
  const gDir: GravityDir = gravityDir === -1 ? -1 : 1;

  const isOverhead = Boolean(
    hazard && (gDir === 1 ? hazard.y + hazard.h < bottomY - 14 : hazard.y > topY + 14),
  );
  const knockX = hazard ? -Math.min(260, runSpeed * 0.42) : runSpeed * 0.25;
  const knockY = (hazard ? (isOverhead ? -160 : -340) : 60) * gDir;

  // Limb-specific angular whip for authentic ragdoll flail (mirrored cleanly when inverted)
  const headVx = knockX + (isOverhead ? -150 : 90);
  const headVy = knockY + (isOverhead ? -40 : -110) * gDir;
  const hipVx = knockX + (isOverhead ? 70 : -60);
  const hipVy = knockY * 0.85;
  const footVx = knockX + (isOverhead ? 120 : -140);
  const footVy = knockY * 0.6 + (isOverhead ? 40 : -180) * gDir;

  const yFromFeet = (offsetFromFeet: number): number =>
    gDir === 1 ? bottomY - offsetFromFeet : topY + offsetFromFeet;
  const yFromHead = (offsetFromHead: number): number =>
    gDir === 1 ? topY + offsetFromHead : bottomY - offsetFromHead;

  let nodes: RagdollNode[];
  if (sliding) {
    nodes = [
      makeNode(box.x + 8, yFromFeet(20), headVx, headVy), // 0 head
      makeNode(box.x + 15, yFromFeet(14), knockX, knockY), // 1 neck
      makeNode(box.x + 28, yFromFeet(10), hipVx, hipVy), // 2 hip
      makeNode(box.x + 12, yFromFeet(4), headVx * 0.9, headVy - 70 * gDir), // 3 handL
      makeNode(box.x + 22, yFromFeet(22), headVx * 1.1, headVy - 120 * gDir), // 4 handR
      makeNode(box.x + 42, yFromFeet(6), footVx, footVy), // 5 footL
      makeNode(box.x + 38, yFromFeet(14), footVx * 0.85, footVy - 60 * gDir), // 6 footR
    ];
  } else {
    nodes = [
      makeNode(cx + 3, yFromHead(7), headVx, headVy), // 0 head
      makeNode(cx + 1, yFromHead(17), knockX, knockY), // 1 neck
      makeNode(cx - 2, yFromHead(34), hipVx, hipVy), // 2 hip
      makeNode(cx - 12, yFromHead(26), headVx * 1.15, headVy - 80 * gDir), // 3 handL
      makeNode(cx + 14, yFromHead(24), headVx * 0.75, headVy - 130 * gDir), // 4 handR
      makeNode(cx - 8, yFromFeet(2), footVx, footVy), // 5 footL
      makeNode(cx + 9, yFromFeet(2), footVx * 0.8, footVy - 70 * gDir), // 6 footR
    ];
  }

  const stickPairs: [number, number][] = [
    [0, 1], // head - neck
    [1, 2], // torso
    [1, 3], // left arm
    [1, 4], // right arm
    [2, 5], // left leg
    [2, 6], // right leg
    [0, 2], // spine brace (prevents head folding into hip)
  ];

  const sticks: RagdollStick[] = stickPairs.map(([a, b]) => ({
    a,
    b,
    length: Math.max(8, dist(nodes[a], nodes[b])),
  }));

  return {
    nodes,
    sticks,
    age: 0,
    maxAge: 3.4,
    gravityDir: gDir,
  };
}

/**
 * Steps Verlet ragdoll physics with gravity, constraint relaxation, and active-dimension platform collisions.
 */
export function updateRagdoll(
  ragdoll: RagdollBody,
  rawDt: number,
  platforms: readonly Platform[],
  activeDimension?: Dimension,
): void {
  const dt = Math.min(Math.max(rawDt, 0), 0.033);
  if (dt <= 0) return;

  ragdoll.age += dt;
  const gDir: GravityDir = ragdoll.gravityDir === -1 ? -1 : 1;
  const gravity = PHYSICS.GRAVITY * 0.88 * gDir;
  const airDrag = 0.992;
  const bounce = 0.42;
  const groundFriction = 0.82;

  // 1. Verlet integration
  for (const n of ragdoll.nodes) {
    const vx = (n.x - n.oldX) * airDrag;
    const vy = (n.y - n.oldY) * airDrag;
    n.oldX = n.x;
    n.oldY = n.y;
    n.x += vx;
    n.y += vy + gravity * dt * dt;
  }

  // 2. Constraint relaxation + surface collisions (4 iterations for stable limbs)
  const minYBound = gDir === -1 ? RIFT.CEILING_DEATH_Y - 80 : 16;
  const maxYBound = WORLD.ABYSS_DEATH_Y + 80;

  for (let iter = 0; iter < 4; iter++) {
    for (const s of ragdoll.sticks) {
      const a = ragdoll.nodes[s.a];
      const b = ragdoll.nodes[s.b];
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const d = Math.hypot(dx, dy) || 0.0001;
      const diff = (s.length - d) / d;
      const ox = dx * diff * 0.5;
      const oy = dy * diff * 0.5;
      a.x -= ox;
      a.y -= oy;
      b.x += ox;
      b.y += oy;
    }

    // Collide each node with active solid ground/ceiling platforms matching gravity direction
    for (const n of ragdoll.nodes) {
      for (const p of platforms) {
        if (p.oneWay || p.collapsed) continue;
        if (activeDimension && !isEntityActiveInDimension(p.dimension, activeDimension)) continue;
        if (n.x < p.x || n.x > p.x + p.w) continue;
        if (gDir === 1) {
          if (p.ceiling) continue;
          if (n.y >= p.y - 3 && n.oldY <= p.y + 18) {
            const vx = n.x - n.oldX;
            const vy = n.y - n.oldY;
            n.y = p.y - 3;
            n.oldY = n.y + vy * bounce;
            n.oldX = n.x - vx * groundFriction;
          }
        } else {
          if (!p.ceiling) continue;
          const ceilBottom = p.y + p.h;
          if (n.y <= ceilBottom + 3 && n.oldY >= ceilBottom - 18) {
            const vx = n.x - n.oldX;
            const vy = n.y - n.oldY;
            n.y = ceilBottom + 3;
            n.oldY = n.y + vy * bounce;
            n.oldX = n.x - vx * groundFriction;
          }
        }
      }
      if (n.y < minYBound) {
        n.y = minYBound;
      }
      if (n.y > maxYBound) {
        n.y = maxYBound;
      }
    }
  }
}
