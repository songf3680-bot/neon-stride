import { PHYSICS, WORLD, type Hazard, type Platform, type Rect } from './types.ts';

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
): RagdollBody {
  const cx = box.x + box.w * 0.5;
  const bottomY = box.y + box.h;
  const topY = box.y;

  const isOverhead = Boolean(hazard && hazard.y + hazard.h < bottomY - 14);
  const knockX = hazard ? -Math.min(260, runSpeed * 0.42) : runSpeed * 0.25;
  const knockY = hazard ? (isOverhead ? -160 : -340) : 60;

  // Limb-specific angular whip for authentic ragdoll flail
  const headVx = knockX + (isOverhead ? -150 : 90);
  const headVy = knockY + (isOverhead ? -40 : -110);
  const hipVx = knockX + (isOverhead ? 70 : -60);
  const hipVy = knockY * 0.85;
  const footVx = knockX + (isOverhead ? 120 : -140);
  const footVy = knockY * 0.6 + (isOverhead ? 40 : -180);

  let nodes: RagdollNode[];
  if (sliding) {
    nodes = [
      makeNode(box.x + 8, bottomY - 20, headVx, headVy), // 0 head
      makeNode(box.x + 15, bottomY - 14, knockX, knockY), // 1 neck
      makeNode(box.x + 28, bottomY - 10, hipVx, hipVy), // 2 hip
      makeNode(box.x + 12, bottomY - 4, headVx * 0.9, headVy - 70), // 3 handL
      makeNode(box.x + 22, bottomY - 22, headVx * 1.1, headVy - 120), // 4 handR
      makeNode(box.x + 42, bottomY - 6, footVx, footVy), // 5 footL
      makeNode(box.x + 38, bottomY - 14, footVx * 0.85, footVy - 60), // 6 footR
    ];
  } else {
    nodes = [
      makeNode(cx + 3, topY + 7, headVx, headVy), // 0 head
      makeNode(cx + 1, topY + 17, knockX, knockY), // 1 neck
      makeNode(cx - 2, topY + 34, hipVx, hipVy), // 2 hip
      makeNode(cx - 12, topY + 26, headVx * 1.15, headVy - 80), // 3 handL
      makeNode(cx + 14, topY + 24, headVx * 0.75, headVy - 130), // 4 handR
      makeNode(cx - 8, bottomY - 2, footVx, footVy), // 5 footL
      makeNode(cx + 9, bottomY - 2, footVx * 0.8, footVy - 70), // 6 footR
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
  };
}

/**
 * Steps Verlet ragdoll physics with gravity, constraint relaxation, and platform/ground collisions.
 */
export function updateRagdoll(ragdoll: RagdollBody, rawDt: number, platforms: readonly Platform[]): void {
  const dt = Math.min(Math.max(rawDt, 0), 0.033);
  if (dt <= 0) return;

  ragdoll.age += dt;
  const gravity = PHYSICS.GRAVITY * 0.88;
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

  // 2. Constraint relaxation + floor collisions (4 iterations for stable limbs)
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

    // Collide each node with solid ground platforms (and fallback floor if above ground)
    for (const n of ragdoll.nodes) {
      for (const p of platforms) {
        if (p.oneWay) continue;
        if (n.x >= p.x && n.x <= p.x + p.w && n.y >= p.y - 3 && n.oldY <= p.y + 18) {
          const vx = n.x - n.oldX;
          const vy = n.y - n.oldY;
          n.y = p.y - 3;
          n.oldY = n.y + vy * bounce;
          n.oldX = n.x - vx * groundFriction;
        }
      }
      // Prevent ragdoll from flying above top of viewport
      if (n.y < 16) {
        n.y = 16;
      }
      // Keep inside abyss bound
      if (n.y > WORLD.ABYSS_DEATH_Y + 80) {
        n.y = WORLD.ABYSS_DEATH_Y + 80;
      }
    }
  }
}
