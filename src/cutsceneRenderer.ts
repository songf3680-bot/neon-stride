import type {
  CutsceneActorKind,
  CutsceneBackdrop,
  CutsceneBeat,
  CutscenePlayer,
  CutscenePose,
  CutscenePropKind,
} from './cutscene.ts';

function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}

function easeOutCubic(t: number): number {
  const u = clamp(t, 0, 1);
  return 1 - Math.pow(1 - u, 3);
}

/**
 * Pure Canvas 2D cinematic stage renderer for Cinema Mode cutscenes.
 * Renders real-world office, black-hole vortex drop, cyber terminals,
 * cryo pods, animated characters, props, and screen effects.
 */
export function renderCutsceneStage(
  ctx: CanvasRenderingContext2D,
  viewW: number,
  viewH: number,
  player: CutscenePlayer,
  elapsed: number,
): void {
  const beat = player.getCurrentBeat();
  if (!beat) return;

  const beatT = player.getBeatElapsed();
  const backdrop: CutsceneBackdrop = beat.backdrop ?? 'cyber_terminal';
  const prop: CutscenePropKind = beat.prop ?? 'none';
  const effect = beat.effect ?? 'none';

  ctx.save();

  // Camera shake on shake / alarm / vortex_pull
  if (effect === 'shake' && beatT < 0.55) {
    const mag = (1 - beatT / 0.55) * 9;
    ctx.translate((Math.sin(elapsed * 95) * mag) | 0, (Math.cos(elapsed * 83) * mag) | 0);
  } else if (effect === 'vortex_pull') {
    const mag = 3.5;
    ctx.translate(Math.sin(elapsed * 42) * mag, Math.cos(elapsed * 37) * mag);
  }

  // 1. Backdrop
  drawBackdrop(ctx, backdrop, viewW, viewH, elapsed, beatT);

  // 2. Center discovery prop / vortex
  const floorY = viewH * 0.72;
  const centerX = viewW * 0.5;
  drawProp(ctx, prop, centerX, floorY, viewW, viewH, elapsed, beatT);

  // 3. Left & Right characters with pose animations & speaking spotlight
  const leftSpeaking =
    beat.speaker === 'SUBJECT-01' || (beat.leftActor === 'subject00' && beat.speaker === 'SUBJECT-00');
  const rightSpeaking =
    beat.speaker === 'ARCHITECT' ||
    (beat.rightActor === 'subject00' && beat.speaker === 'SUBJECT-00') ||
    (beat.rightActor === 'subject02' && beat.speaker === 'SUBJECT-02');

  if (beat.leftActor) {
    const baseX = backdrop === 'black_hole' ? centerX : viewW * 0.28;
    const baseY = backdrop === 'black_hole' ? viewH * 0.48 : floorY;
    drawActor(
      ctx,
      beat.leftActor,
      baseX,
      baseY,
      1,
      beat.leftPose ?? 'idle',
      leftSpeaking,
      elapsed,
      beatT,
    );
  }

  if (beat.rightActor) {
    const baseX = viewW * 0.72;
    const baseY = floorY;
    drawActor(
      ctx,
      beat.rightActor,
      baseX,
      baseY,
      -1,
      beat.rightPose ?? 'idle',
      rightSpeaking,
      elapsed,
      beatT,
    );
  }

  // 4. Cinematic effects (flash, alarm, glitch bars)
  drawScreenEffect(ctx, effect, viewW, viewH, elapsed, beatT);

  // 5. Subtle vignette for cinema depth
  const vig = ctx.createRadialGradient(
    viewW * 0.5,
    viewH * 0.48,
    Math.min(viewW, viewH) * 0.25,
    viewW * 0.5,
    viewH * 0.5,
    Math.max(viewW, viewH) * 0.72,
  );
  vig.addColorStop(0, 'rgba(0,0,0,0)');
  vig.addColorStop(1, 'rgba(2,4,12,0.58)');
  ctx.fillStyle = vig;
  ctx.fillRect(0, 0, viewW, viewH);

  ctx.restore();
}

function drawBackdrop(
  ctx: CanvasRenderingContext2D,
  kind: CutsceneBackdrop,
  w: number,
  h: number,
  t: number,
  beatT: number,
): void {
  const floorY = h * 0.72;

  if (kind === 'real_office') {
    // Warm rainy night office — stark contrast with the cold neon cyber world
    const bg = ctx.createLinearGradient(0, 0, 0, h);
    bg.addColorStop(0, '#141926');
    bg.addColorStop(0.65, '#1d2233');
    bg.addColorStop(1, '#0d1018');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, w, h);

    // Rainy night window in center-back
    const winW = Math.min(360, w * 0.46);
    const winH = h * 0.4;
    const winX = w * 0.5 - winW * 0.5;
    const winY = h * 0.14;
    const sky = ctx.createLinearGradient(0, winY, 0, winY + winH);
    sky.addColorStop(0, '#0a1228');
    sky.addColorStop(1, '#1a2442');
    ctx.fillStyle = sky;
    ctx.fillRect(winX, winY, winW, winH);

    // Distant warm city lights through window
    ctx.fillStyle = '#0e162c';
    for (let i = 0; i < 8; i++) {
      const bx = winX + i * (winW / 8);
      const bh = 36 + ((i * 29) % 58);
      ctx.fillRect(bx + 2, winY + winH - bh, winW / 8 - 4, bh);
      ctx.fillStyle = i % 2 === 0 ? 'rgba(255, 196, 112, 0.55)' : 'rgba(120, 210, 255, 0.45)';
      ctx.fillRect(bx + 8, winY + winH - bh + 10, 6, 4);
      ctx.fillRect(bx + 18, winY + winH - bh + 22, 6, 4);
      ctx.fillStyle = '#0e162c';
    }

    // Falling rain streaks inside window
    ctx.save();
    ctx.beginPath();
    ctx.rect(winX, winY, winW, winH);
    ctx.clip();
    ctx.strokeStyle = 'rgba(170, 210, 255, 0.28)';
    ctx.lineWidth = 1.2;
    for (let i = 0; i < 36; i++) {
      const rx = winX + ((i * 37 + t * 55) % (winW + 40)) - 20;
      const ry = winY + ((i * 53 + t * 240) % (winH + 30)) - 15;
      ctx.beginPath();
      ctx.moveTo(rx, ry);
      ctx.lineTo(rx - 5, ry + 16);
      ctx.stroke();
    }
    ctx.restore();

    // Window frame mullions
    ctx.strokeStyle = '#2d354c';
    ctx.lineWidth = 4;
    ctx.strokeRect(winX, winY, winW, winH);
    ctx.beginPath();
    ctx.moveTo(winX + winW * 0.5, winY);
    ctx.lineTo(winX + winW * 0.5, winY + winH);
    ctx.stroke();

    // Warm desk lamp glow cone
    const lamp = ctx.createRadialGradient(w * 0.5, floorY - 70, 12, w * 0.5, floorY - 30, 260);
    lamp.addColorStop(0, 'rgba(255, 192, 110, 0.22)');
    lamp.addColorStop(1, 'rgba(255, 192, 110, 0)');
    ctx.fillStyle = lamp;
    ctx.fillRect(0, 0, w, h);

    // Office floor & desk silhouette
    ctx.fillStyle = '#121520';
    ctx.fillRect(0, floorY, w, h - floorY);
    ctx.strokeStyle = 'rgba(255, 196, 120, 0.26)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(0, floorY);
    ctx.lineTo(w, floorY);
    ctx.stroke();

    // Desk & glowing monitor on right-center
    const deskX = w * 0.43;
    const deskW = 110;
    ctx.fillStyle = '#242a3d';
    ctx.fillRect(deskX, floorY - 40, deskW, 8);
    ctx.fillRect(deskX + 10, floorY - 32, 8, 32);
    ctx.fillRect(deskX + deskW - 18, floorY - 32, 8, 32);
    // Monitor
    ctx.fillStyle = '#0c182a';
    ctx.fillRect(deskX + 34, floorY - 70, 44, 26);
    ctx.strokeStyle = '#38f9ff';
    ctx.lineWidth = 1.5;
    ctx.strokeRect(deskX + 34, floorY - 70, 44, 26);
    // Warm coffee/soy milk cup on desk
    ctx.fillStyle = '#f5d29c';
    ctx.fillRect(deskX + 14, floorY - 52, 10, 12);
    return;
  }

  if (kind === 'black_hole') {
    // Deep void + swirling neon event horizon
    const bg = ctx.createRadialGradient(w * 0.5, h * 0.48, 12, w * 0.5, h * 0.48, Math.max(w, h) * 0.68);
    bg.addColorStop(0, '#020108');
    bg.addColorStop(0.28, '#19083a');
    bg.addColorStop(0.62, '#090922');
    bg.addColorStop(1, '#03040b');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, w, h);

    const cx = w * 0.5;
    const cy = h * 0.48;
    // Swirling spiral arms
    ctx.save();
    ctx.translate(cx, cy);
    for (let ring = 0; ring < 7; ring++) {
      const r = 34 + ring * 34 + Math.sin(t * 4 + ring) * 4;
      ctx.save();
      ctx.rotate(t * (1.8 - ring * 0.16) * (ring % 2 === 0 ? 1 : -1));
      ctx.strokeStyle = ring % 2 === 0 ? 'rgba(0, 240, 255, 0.45)' : 'rgba(212, 115, 255, 0.48)';
      ctx.lineWidth = 3.2 - ring * 0.3;
      ctx.setLineDash([28 + ring * 8, 18 + ring * 6]);
      ctx.beginPath();
      ctx.arc(0, 0, r, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }
    ctx.setLineDash([]);

    // Inward data streaks pulled into singularity
    for (let i = 0; i < 42; i++) {
      const angle = (i / 42) * Math.PI * 2 + t * 0.9;
      const dist = ((280 - ((t * 170 + i * 31) % 260)) + 20);
      const x1 = Math.cos(angle) * dist;
      const y1 = Math.sin(angle) * dist * 0.72;
      const x2 = Math.cos(angle) * (dist + 28);
      const y2 = Math.sin(angle) * (dist + 28) * 0.72;
      ctx.strokeStyle = i % 3 === 0 ? 'rgba(255, 77, 150, 0.7)' : 'rgba(0, 240, 255, 0.65)';
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.moveTo(x1, y1);
      ctx.lineTo(x2, y2);
      ctx.stroke();
    }

    // Event horizon black core + accretion glow
    const coreR = 28 + Math.sin(t * 7) * 3 + Math.min(10, beatT * 4);
    ctx.fillStyle = '#000000';
    ctx.beginPath();
    ctx.arc(0, 0, coreR, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#7df9ff';
    ctx.lineWidth = 2.6;
    ctx.shadowColor = '#00f0ff';
    ctx.shadowBlur = 18;
    ctx.stroke();
    ctx.restore();
    return;
  }

  // Cyber stages: cyber_terminal | b2_cryo | root_core
  const palette =
    kind === 'root_core'
      ? { top: '#18051a', bottom: '#2d0a24', accent: '#ff3366', grid: 'rgba(255, 51, 102, 0.16)' }
      : kind === 'b2_cryo'
        ? { top: '#05141e', bottom: '#0a2233', accent: '#22f59e', grid: 'rgba(34, 245, 158, 0.14)' }
        : { top: '#060c22', bottom: '#0e1738', accent: '#00f0ff', grid: 'rgba(0, 240, 255, 0.15)' };

  const bg = ctx.createLinearGradient(0, 0, 0, h);
  bg.addColorStop(0, palette.top);
  bg.addColorStop(0.7, palette.bottom);
  bg.addColorStop(1, '#040610');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, w, h);

  // Perspective cyber grid on floor
  ctx.strokeStyle = palette.grid;
  ctx.lineWidth = 1;
  for (let i = -8; i <= 8; i++) {
    ctx.beginPath();
    ctx.moveTo(w * 0.5 + i * 38, floorY);
    ctx.lineTo(w * 0.5 + i * 110, h);
    ctx.stroke();
  }
  for (let r = 0; r < 5; r++) {
    const y = floorY + (r + 1) * ((h - floorY) / 5);
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(w, y);
    ctx.stroke();
  }

  // Horizon line + center spotlight beam
  ctx.strokeStyle = palette.accent;
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(0, floorY);
  ctx.lineTo(w, floorY);
  ctx.stroke();

  const beam = ctx.createRadialGradient(w * 0.5, floorY - 60, 10, w * 0.5, floorY - 40, 240);
  beam.addColorStop(0, `${palette.accent}33`);
  beam.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = beam;
  ctx.fillRect(0, 0, w, h);

  // Background server pillars
  ctx.fillStyle = 'rgba(8, 12, 26, 0.72)';
  for (let i = 0; i < 6; i++) {
    const px = w * (0.08 + i * 0.165);
    const ph = 90 + ((i * 37) % 70);
    ctx.fillRect(px, floorY - ph, 26, ph);
    ctx.fillStyle = palette.accent;
    ctx.globalAlpha = 0.28 + 0.18 * Math.sin(t * 3 + i);
    ctx.fillRect(px + 6, floorY - ph + 12, 14, 3);
    ctx.fillRect(px + 6, floorY - ph + 24, 10, 3);
    ctx.globalAlpha = 1;
    ctx.fillStyle = 'rgba(8, 12, 26, 0.72)';
  }
}

function drawProp(
  ctx: CanvasRenderingContext2D,
  prop: CutscenePropKind,
  cx: number,
  floorY: number,
  _w: number,
  _h: number,
  t: number,
  _beatT: number,
): void {
  if (prop === 'none' || prop === 'black_hole') return;

  ctx.save();
  const hover = Math.sin(t * 3.6) * 6;

  if (prop === 'work_badge') {
    // Glowing real-world press badge floating over a cyber pedestal
    ctx.fillStyle = 'rgba(0, 240, 255, 0.18)';
    ctx.beginPath();
    ctx.ellipse(cx, floorY - 2, 34, 7, 0, 0, Math.PI * 2);
    ctx.fill();

    const by = floorY - 78 + hover;
    ctx.strokeStyle = '#ffd166';
    ctx.lineWidth = 2;
    ctx.fillStyle = 'rgba(18, 28, 48, 0.92)';
    ctx.beginPath();
    ctx.roundRect(cx - 22, by, 44, 54, 6);
    ctx.fill();
    ctx.stroke();
    // Photo box & stripe
    ctx.fillStyle = '#38f9ff';
    ctx.fillRect(cx - 14, by + 10, 28, 18);
    ctx.fillStyle = '#ffd166';
    ctx.fillRect(cx - 14, by + 34, 28, 4);
    ctx.fillRect(cx - 14, by + 42, 18, 3);
  } else if (prop === 'hologram_terminal') {
    // Floating rotating hologram diamond & data rings
    const cy = floorY - 76 + hover;
    ctx.strokeStyle = '#00f0ff';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.ellipse(cx, cy + 32, 32, 9, 0, 0, Math.PI * 2);
    ctx.stroke();
    ctx.fillStyle = 'rgba(0, 240, 255, 0.25)';
    ctx.beginPath();
    ctx.moveTo(cx, cy - 26);
    ctx.lineTo(cx + 22, cy);
    ctx.lineTo(cx, cy + 26);
    ctx.lineTo(cx - 22, cy);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
  } else if (prop === 'audio_core') {
    // Pulsing synthwave equalizer ring
    const cy = floorY - 76 + hover * 0.6;
    const pulse = 26 + Math.sin(t * 9) * 5;
    ctx.strokeStyle = '#d473ff';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(cx, cy, pulse, 0, Math.PI * 2);
    ctx.stroke();
    for (let i = -2; i <= 2; i++) {
      const bh = 12 + Math.abs(Math.sin(t * 7 + i * 1.1)) * 22;
      ctx.fillStyle = i === 0 ? '#7df9ff' : '#d473ff';
      ctx.fillRect(cx + i * 8 - 2.5, cy - bh * 0.5, 5, bh);
    }
  } else if (prop === 'cryo_pod') {
    // Glass B2 stasis chamber with green ECG wave
    ctx.fillStyle = 'rgba(10, 32, 42, 0.85)';
    ctx.strokeStyle = '#22f59e';
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    ctx.roundRect(cx - 26, floorY - 118, 52, 114, 14);
    ctx.fill();
    ctx.stroke();
    // Silhouette inside
    ctx.fillStyle = 'rgba(34, 245, 158, 0.28)';
    ctx.beginPath();
    ctx.arc(cx, floorY - 86, 10, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillRect(cx - 10, floorY - 72, 20, 44);
    // ECG line across glass
    ctx.strokeStyle = '#7dffcc';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.moveTo(cx - 20, floorY - 46);
    ctx.lineTo(cx - 6, floorY - 46);
    ctx.lineTo(cx - 2, floorY - 60);
    ctx.lineTo(cx + 3, floorY - 36);
    ctx.lineTo(cx + 8, floorY - 46);
    ctx.lineTo(cx + 20, floorY - 46);
    ctx.stroke();
  } else if (prop === 'root_throne') {
    // Massive crimson root server monolith
    ctx.fillStyle = 'rgba(30, 8, 24, 0.92)';
    ctx.strokeStyle = '#ff3366';
    ctx.lineWidth = 2.5;
    ctx.fillRect(cx - 34, floorY - 134, 68, 134);
    ctx.strokeRect(cx - 34, floorY - 134, 68, 134);
    ctx.fillStyle = '#ff3366';
    for (let r = 0; r < 5; r++) {
      ctx.globalAlpha = 0.45 + 0.45 * Math.sin(t * 6 + r);
      ctx.fillRect(cx - 22, floorY - 118 + r * 22, 44, 6);
    }
    ctx.globalAlpha = 1;
  }

  ctx.restore();
}

function getActorColors(kind: CutsceneActorKind): {
  body: string;
  trim: string;
  visor: string;
  hologram: boolean;
} {
  switch (kind) {
    case 'protagonist_human':
      return { body: '#2c3652', trim: '#ffd166', visor: '#f7d6b5', hologram: false };
    case 'protagonist_cyber':
      return { body: '#0c1c36', trim: '#00f0ff', visor: '#7df9ff', hologram: false };
    case 'architect':
      return { body: '#260d1c', trim: '#ff3366', visor: '#ff6b9d', hologram: true };
    case 'subject00':
      return { body: '#1f1038', trim: '#d473ff', visor: '#f0b8ff', hologram: true };
    case 'subject02':
      return { body: '#0c2920', trim: '#22f59e', visor: '#8effcf', hologram: true };
  }
}

function drawActor(
  ctx: CanvasRenderingContext2D,
  kind: CutsceneActorKind,
  baseX: number,
  baseY: number,
  facing: 1 | -1,
  pose: CutscenePose,
  speaking: boolean,
  t: number,
  beatT: number,
): void {
  const colors = getActorColors(kind);
  let x = baseX;
  let y = baseY;
  let rot = 0;
  let alpha = 1;
  let scale = 1;

  if (pose === 'walk_in') {
    const p = easeOutCubic(beatT / 0.65);
    x = baseX - facing * 130 * (1 - p);
    y += Math.abs(Math.sin(t * 14)) * -4 * (1 - p);
  } else if (pose === 'shock') {
    const recoil = Math.exp(-beatT * 6) * 18;
    x -= facing * recoil;
    rot = -facing * 0.12 * Math.exp(-beatT * 4);
  } else if (pose === 'confront') {
    x += facing * 22 * easeOutCubic(beatT / 0.35);
    rot = facing * 0.06;
  } else if (pose === 'fall') {
    // Tumbling into the black hole singularity
    rot = t * 4.5;
    scale = clamp(1.05 - beatT * 0.14, 0.55, 1.05);
    y += Math.sin(t * 6) * 10;
  } else if (pose === 'kneel') {
    y += 18;
    rot = facing * 0.18;
  } else if (pose === 'vanish') {
    alpha = clamp(1 - beatT / 0.6, 0, 1);
  }

  if (alpha <= 0.02) return;

  const breath = Math.sin(t * 3.5 + (facing > 0 ? 0 : 1.7)) * 2.2;
  const talkPulse = speaking ? Math.sin(t * 18) * 1.8 : 0;

  ctx.save();
  ctx.translate(x, y);
  ctx.scale(scale, scale);
  ctx.rotate(rot);
  ctx.globalAlpha = colors.hologram ? alpha * (0.82 + Math.sin(t * 24) * 0.08) : alpha;

  // Ground shadow (skip when falling in vortex)
  if (pose !== 'fall') {
    ctx.fillStyle = 'rgba(0, 0, 0, 0.45)';
    ctx.beginPath();
    ctx.ellipse(0, 0, 24, 6, 0, 0, Math.PI * 2);
    ctx.fill();
  }

  // Speaking aura ring
  if (speaking) {
    ctx.strokeStyle = colors.trim;
    ctx.lineWidth = 2;
    ctx.globalAlpha *= 0.65;
    ctx.beginPath();
    ctx.ellipse(0, -2, 30 + Math.sin(t * 8) * 4, 8, 0, 0, Math.PI * 2);
    ctx.stroke();
    ctx.globalAlpha = colors.hologram ? alpha * 0.86 : alpha;
  }

  // Legs
  const legH = pose === 'kneel' ? 14 : 28;
  ctx.strokeStyle = colors.trim;
  ctx.lineWidth = 5;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(-7, -legH);
  ctx.lineTo(-10, -2);
  ctx.moveTo(7, -legH);
  ctx.lineTo(10, -2);
  ctx.stroke();

  // Torso (coat / cyber jacket) + signature flowing cyber scarf matching gameplay runner
  const torsoTop = -legH - 36 + breath;
  if (kind !== 'protagonist_human') {
    const flutter = Math.sin(t * 7) * 4;
    ctx.strokeStyle = colors.visor;
    ctx.lineWidth = 4;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(-facing * 6, torsoTop + 3);
    ctx.quadraticCurveTo(-facing * 20, torsoTop - 1 + flutter, -facing * 32, torsoTop + 8 - flutter * 0.5);
    ctx.stroke();
  }
  ctx.fillStyle = colors.body;
  ctx.strokeStyle = colors.trim;
  ctx.lineWidth = 2.2;
  ctx.beginPath();
  ctx.roundRect(-16, torsoTop, 32, 38, 7);
  ctx.fill();
  ctx.stroke();

  // Chest energy stripe matching gameplay jacket
  ctx.fillStyle = colors.trim;
  ctx.fillRect(-3, torsoTop + 8, 6, 20);

  // Head
  const headY = torsoTop - 15 + talkPulse * 0.4;
  ctx.fillStyle = kind === 'protagonist_human' ? '#f1c7a4' : colors.body;
  ctx.strokeStyle = colors.trim;
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.arc(0, headY, 13, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  // Hair / Visor detail
  if (kind === 'protagonist_human') {
    ctx.fillStyle = '#141824';
    ctx.beginPath();
    ctx.arc(0, headY - 3, 13, Math.PI, Math.PI * 2);
    ctx.fill();
    // Eyes looking toward partner
    ctx.fillStyle = '#141824';
    ctx.fillRect(facing * 4, headY - 1, 3, 3);
  } else {
    ctx.fillStyle = colors.visor;
    ctx.shadowColor = colors.trim;
    ctx.shadowBlur = speaking ? 12 : 6;
    ctx.fillRect(facing > 0 ? 1 : -11, headY - 4, 10, 5);
    ctx.shadowBlur = 0;
  }

  // Expressive arm gesture when talking or confronting
  if (pose === 'confront' || pose === 'talk' || speaking) {
    ctx.strokeStyle = colors.trim;
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.moveTo(facing * 12, torsoTop + 12);
    ctx.lineTo(facing * (pose === 'confront' ? 32 : 24), torsoTop + (pose === 'confront' ? 6 : 16 + talkPulse));
    ctx.stroke();
  }

  // Hologram scanlines
  if (colors.hologram) {
    ctx.fillStyle = `${colors.trim}44`;
    const scanY = torsoTop - 22 + ((t * 55) % 86);
    ctx.fillRect(-20, scanY, 40, 2);
  }

  ctx.restore();
}

function drawScreenEffect(
  ctx: CanvasRenderingContext2D,
  effect: CutsceneBeat['effect'],
  w: number,
  h: number,
  t: number,
  beatT: number,
): void {
  if (!effect || effect === 'none') return;

  if (effect === 'flash' && beatT < 0.35) {
    ctx.fillStyle = `rgba(255, 255, 255, ${(1 - beatT / 0.35) * 0.55})`;
    ctx.fillRect(0, 0, w, h);
  } else if (effect === 'alarm') {
    const pulse = (Math.sin(t * 12) * 0.5 + 0.5) * 0.24;
    ctx.fillStyle = `rgba(255, 36, 78, ${pulse})`;
    ctx.fillRect(0, 0, w, h);
  } else if (effect === 'glitch' && beatT < 0.7) {
    for (let i = 0; i < 6; i++) {
      const gy = ((i * 71 + Math.floor(t * 240)) % Math.max(1, h | 0));
      ctx.fillStyle = i % 2 === 0 ? 'rgba(0, 240, 255, 0.22)' : 'rgba(255, 46, 151, 0.22)';
      ctx.fillRect(0, gy, w, 4 + (i % 3) * 3);
    }
  }
}
