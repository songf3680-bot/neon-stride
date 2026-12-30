import type { CutscenePlayer } from './cutscene.ts';
import { renderCutsceneStage } from './cutsceneRenderer.ts';
import type { NeonRunnerGame } from './game.ts';
import { getSurpriseEventDef } from './events.ts';
import { isEntityActiveInDimension } from './riftChunks.ts';
import { resolveSkinColors } from './skins.ts';
import {
  PHYSICS,
  RIFT,
  THEMES,
  WORLD,
  isOverheadHazard,
  type EnergyOrb,
  type Hazard,
  type Platform,
  type ThemePalette,
} from './types.ts';

function lerpHex(hexA: string, hexB: string, t: number): string {
  const a = parseInt(hexA.slice(1), 16);
  const b = parseInt(hexB.slice(1), 16);
  const ar = (a >> 16) & 255;
  const ag = (a >> 8) & 255;
  const ab = a & 255;
  const br = (b >> 16) & 255;
  const bg = (b >> 8) & 255;
  const bb = b & 255;
  const r = Math.round(ar + (br - ar) * t);
  const g = Math.round(ag + (bg - ag) * t);
  const bl = Math.round(ab + (bb - ab) * t);
  return `#${((1 << 24) | (r << 16) | (g << 8) | bl).toString(16).slice(1)}`;
}

function getBlendedTheme(game: NeonRunnerGame): ThemePalette {
  const curr = game.getCurrentTheme();
  let base = curr;
  if (game.themeBlend < 1 && game.prevThemeIndex !== game.themeIndex) {
    const prev = THEMES[Math.min(game.prevThemeIndex, THEMES.length - 1)];
    const t = game.themeBlend;
    base = {
      ...curr,
      bgTop: lerpHex(prev.bgTop, curr.bgTop, t),
      bgBottom: lerpHex(prev.bgBottom, curr.bgBottom, t),
      horizon: lerpHex(prev.horizon, curr.horizon, t),
      primary: lerpHex(prev.primary, curr.primary, t),
      secondary: lerpHex(prev.secondary, curr.secondary, t),
      rail: lerpHex(prev.rail, curr.rail, t),
    };
  }
  if (game.riftAbilities.dimension && game.dimension === 'virtual') {
    return {
      ...base,
      bgTop: '#16040f',
      bgBottom: '#2a071b',
      grid: 'rgba(255, 42, 95, 0.22)',
      horizon: '#ff2a5f',
      primary: RIFT.VIRTUAL_COLOR,
      secondary: '#ff85a1',
      rail: '#ff4d7d',
    };
  }
  return base;
}

interface ViewportMetrics {
  cssW: number;
  cssH: number;
  dpr: number;
  scale: number;
  viewW: number;
  viewH: number;
  offsetY: number;
}

export class NeonRenderer {
  private readonly canvas: HTMLCanvasElement;
  private readonly ctx: CanvasRenderingContext2D;
  private metrics: ViewportMetrics;

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
    const context = canvas.getContext('2d');
    if (!context) {
      throw new Error('Could not initialize 2D canvas context');
    }
    this.ctx = context;
    this.metrics = this.computeMetrics();
    this.applyCanvasSize();
  }

  private computeMetrics(): ViewportMetrics {
    const vv = window.visualViewport;
    const cssW = Math.max(200, Math.round(vv ? vv.width : window.innerWidth));
    const cssH = Math.max(200, Math.round(vv ? vv.height : window.innerHeight));
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const scale = Math.min(cssW / WORLD.MIN_VIEW_WIDTH, cssH / WORLD.MIN_VIEW_HEIGHT);
    const viewW = cssW / scale;
    const viewH = cssH / scale;
    const offsetY = (viewH - WORLD.MIN_VIEW_HEIGHT) / 2;
    return { cssW, cssH, dpr, scale, viewW, viewH, offsetY };
  }

  public resize(): number {
    this.metrics = this.computeMetrics();
    this.applyCanvasSize();
    return this.metrics.viewW;
  }

  private applyCanvasSize(): void {
    const { cssW, cssH, dpr } = this.metrics;
    this.canvas.width = Math.round(cssW * dpr);
    this.canvas.height = Math.round(cssH * dpr);
    this.canvas.style.width = `${cssW}px`;
    this.canvas.style.height = `${cssH}px`;
  }

  public render(game: NeonRunnerGame, cutscene?: CutscenePlayer | null): void {
    const ctx = this.ctx;
    const { dpr, scale, viewW, viewH, offsetY } = this.metrics;

    if (cutscene && cutscene.isActive()) {
      ctx.save();
      ctx.setTransform(dpr * scale, 0, 0, dpr * scale, 0, 0);
      renderCutsceneStage(ctx, viewW, viewH, cutscene, game.elapsedTime);
      ctx.restore();
      return;
    }

    const theme = getBlendedTheme(game);
    const beat = game.audio.getBeatPulse();

    ctx.save();
    ctx.setTransform(dpr * scale, 0, 0, dpr * scale, 0, 0);

    // 1. Full-viewport cyber backdrop (extends seamlessly above/below playfield on mobile portrait)
    this.drawBackdrop(ctx, game, theme, viewW, viewH, offsetY, beat);

    // 2. Apply screen shake + playfield vertical centering
    let shakeX = 0;
    let shakeY = 0;
    if (game.shakeTimer > 0) {
      const mag = (game.shakeTimer / PHYSICS.SHAKE_DURATION) * game.shakeIntensity;
      shakeX = (Math.random() - 0.5) * 2 * mag;
      shakeY = (Math.random() - 0.5) * 2 * mag;
    }

    ctx.save();
    ctx.translate(shakeX, offsetY + shakeY);

    // 3. Speed lines at high velocity (kicks in smoothly during mid-to-late ramp)
    if (game.state === 'PLAYING' && game.speed > 380) {
      this.drawSpeedLines(ctx, game, theme, viewW);
    }

    // 4. Platforms (solid ground + glowing one-way floating rails + ceiling/dimension tracks)
    for (const p of game.platforms) {
      if (p.collapsed || p.x + p.w < -40 || p.x > viewW + 40) continue;
      this.drawPlatform(ctx, p, theme, game.worldScroll, game.dimension, game.elapsedTime);
    }

    // 5. Energy orbs
    for (const o of game.orbs) {
      if (o.collected || o.x < -30 || o.x > viewW + 30) continue;
      const ghost = !isEntityActiveInDimension(o.dimension, game.dimension);
      if (ghost) {
        this.drawGhostOrb(ctx, o);
      } else {
        this.drawOrb(ctx, o, theme, game.elapsedTime);
      }
    }

    // 6. Hazards & Story Firewall Exit Gate
    for (const h of game.hazards) {
      if (h.x + h.w < -40 || h.x > viewW + 40) continue;
      const ghost = !isEntityActiveInDimension(h.dimension, game.dimension);
      if (ghost) {
        this.drawGhostHazard(ctx, h);
      } else {
        this.drawHazard(ctx, h, theme, game.elapsedTime);
      }
    }
    this.drawGoalGate(ctx, game, theme, viewW);

    // 7. Afterimages & Runner (or physics ragdoll tumbling on GAME_OVER impact)
    this.drawAfterimages(ctx, game, theme);
    if (game.state !== 'GAME_OVER') {
      this.drawPlayer(ctx, game, theme);
    } else if (game.ragdoll) {
      this.drawRagdoll(ctx, game, theme);
    }

    // 8. Particles, tutorial hints & floating reward text
    this.drawParticles(ctx, game);
    if (game.shouldShowTutorialHints()) {
      this.drawTutorialHints(ctx, game, theme);
    }
    this.drawFloatingTexts(ctx, game);

    ctx.restore();

    // 9. Dramatic neon color-shift flash & v1.6 Rift space-tear / RGB chroma / gravity wave FX
    if (game.tierFlashTimer > 0) {
      const alpha = (game.tierFlashTimer / 0.55) * (game.save.reducedMotion ? 0.12 : 0.28);
      ctx.fillStyle = theme.primary;
      ctx.globalAlpha = alpha;
      ctx.fillRect(0, 0, viewW, viewH);
      ctx.globalAlpha = 1;
    }
    this.drawRiftScreenFx(ctx, game, viewW, viewH);

    // 10. Surprise-event frame, banner and remaining-time bar (story comm now renders via crisp DOM bar)
    this.drawSurpriseEventOverlay(ctx, game, viewW, viewH);

    ctx.restore();
  }

  private drawRagdoll(ctx: CanvasRenderingContext2D, game: NeonRunnerGame, theme: ThemePalette): void {
    const rag = game.ragdoll;
    if (!rag || rag.age >= rag.maxAge) return;

    const skin = game.getEquippedSkin();
    const colors = resolveSkinColors(skin, theme);
    const fade = rag.age > rag.maxAge - 0.6 ? Math.max(0, (rag.maxAge - rag.age) / 0.6) : 1;
    const [head, neck, hip, handL, handR, footL, footR] = rag.nodes;

    ctx.save();
    ctx.globalAlpha = fade;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';

    // Limbs (arms & legs)
    ctx.strokeStyle = colors.secondary;
    ctx.lineWidth = 4.5;
    ctx.beginPath();
    ctx.moveTo(neck.x, neck.y);
    ctx.lineTo(handL.x, handL.y);
    ctx.moveTo(neck.x, neck.y);
    ctx.lineTo(handR.x, handR.y);
    ctx.moveTo(hip.x, hip.y);
    ctx.lineTo(footL.x, footL.y);
    ctx.moveTo(hip.x, hip.y);
    ctx.lineTo(footR.x, footR.y);
    ctx.stroke();

    // Glowing torso core
    ctx.strokeStyle = colors.primary;
    ctx.shadowColor = colors.primary;
    ctx.shadowBlur = 10;
    ctx.lineWidth = 8;
    ctx.beginPath();
    ctx.moveTo(neck.x, neck.y);
    ctx.lineTo(hip.x, hip.y);
    ctx.stroke();

    // Joint dots for articulated puppet clarity
    ctx.shadowBlur = 0;
    ctx.fillStyle = '#ffffff';
    for (const j of [neck, hip, handL, handR, footL, footR]) {
      ctx.beginPath();
      ctx.arc(j.x, j.y, 2.3, 0, Math.PI * 2);
      ctx.fill();
    }

    // Head with visor
    const headAngle = Math.atan2(neck.y - head.y, neck.x - head.x) - Math.PI / 2;
    ctx.translate(head.x, head.y);
    ctx.rotate(headAngle);
    ctx.fillStyle = colors.bodyFill;
    ctx.strokeStyle = colors.primary;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(0, 0, 7.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = colors.visor;
    ctx.fillRect(1, -2.5, 6, 4);

    ctx.restore();
  }

  private drawGoalGate(
    ctx: CanvasRenderingContext2D,
    game: NeonRunnerGame,
    theme: ThemePalette,
    viewW: number,
  ): void {
    const gateX = game.getGoalGateWorldX();
    if (gateX === null || gateX < -80 || gateX > viewW + 80) return;

    const gateH = 210;
    const gateW = 28;
    const topY = WORLD.GROUND_Y - gateH;
    const pulse = 0.72 + Math.sin(game.elapsedTime * 10) * 0.22;

    ctx.save();
    // Translucent energy curtain
    ctx.fillStyle = `${theme.primary}33`;
    ctx.fillRect(gateX - gateW / 2, topY, gateW, gateH);

    // Side pillars
    ctx.fillStyle = theme.primary;
    ctx.fillRect(gateX - gateW / 2, topY, 4, gateH);
    ctx.fillRect(gateX + gateW / 2 - 4, topY, 4, gateH);
    ctx.fillStyle = '#ffffff';
    ctx.globalAlpha = pulse;
    ctx.fillRect(gateX - 2, topY + 6, 4, gateH - 12);
    ctx.globalAlpha = 1;

    // Header badge
    const label = game.currentStoryLevelId === 12 ? 'ROOT CORE' : 'FIREWALL EXIT';
    ctx.font = `800 11px 'JetBrains Mono', ui-monospace, monospace`;
    const tw = ctx.measureText(label).width + 16;
    ctx.fillStyle = 'rgba(5, 10, 26, 0.9)';
    ctx.strokeStyle = theme.primary;
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.roundRect(gateX - tw / 2, topY - 28, tw, 22, 6);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = theme.primary;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(label, gateX, topY - 17);
    ctx.restore();
  }

  private drawSurpriseEventOverlay(
    ctx: CanvasRenderingContext2D,
    game: NeonRunnerGame,
    viewW: number,
    viewH: number,
  ): void {
    if (game.state !== 'PLAYING' || !game.activeEvent || game.eventTimer <= 0) return;
    const def = getSurpriseEventDef(game.activeEvent);
    const progress = game.eventTotalDuration > 0 ? Math.max(0, Math.min(1, game.eventTimer / game.eventTotalDuration)) : 0;
    const pulse = 0.78 + Math.sin(game.elapsedTime * 8) * 0.12;
    const by = this.metrics.offsetY + WORLD.GROUND_Y - 164;
    const bw = 292;
    const bh = 48;
    const bx = (viewW - bw) / 2;

    ctx.save();
    ctx.globalAlpha = pulse;
    ctx.strokeStyle = def.color;
    ctx.lineWidth = 4;
    ctx.strokeRect(2, 2, viewW - 4, viewH - 4);
    ctx.globalAlpha = 1;

    ctx.fillStyle = 'rgba(5, 10, 26, 0.88)';
    ctx.strokeStyle = def.color;
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.roundRect(bx, by, bw, bh, 14);
    ctx.fill();
    ctx.stroke();

    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = def.color;
    ctx.font = `800 14px 'JetBrains Mono', ui-monospace, monospace`;
    ctx.fillText(`${def.name} · ${def.code}`, bx + 14, by + 17);
    ctx.textAlign = 'right';
    ctx.fillStyle = '#ffffff';
    ctx.fillText(`${Math.ceil(game.eventTimer)}s`, bx + bw - 14, by + 17);

    const barX = bx + 14;
    const barY = by + bh - 13;
    const barW = bw - 28;
    ctx.fillStyle = 'rgba(255, 255, 255, 0.14)';
    ctx.fillRect(barX, barY, barW, 4);
    ctx.fillStyle = def.color;
    ctx.fillRect(barX, barY, barW * progress, 4);
    ctx.restore();
  }

  private drawBackdrop(
    ctx: CanvasRenderingContext2D,
    game: NeonRunnerGame,
    theme: ThemePalette,
    viewW: number,
    viewH: number,
    offsetY: number,
    beat: number,
  ): void {
    const grad = ctx.createLinearGradient(0, 0, 0, viewH);
    grad.addColorStop(0, theme.bgTop);
    grad.addColorStop(0.65, theme.bgBottom);
    grad.addColorStop(1, '#04050c');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, viewW, viewH);

    const horizonY = offsetY + WORLD.GROUND_Y;

    // Beat-reactive neon horizon glow
    const glowRadius = Math.max(viewW, 420) * (0.55 + beat * 0.08);
    const glow = ctx.createRadialGradient(
      viewW * 0.62,
      horizonY - 24,
      12,
      viewW * 0.62,
      horizonY - 24,
      glowRadius,
    );
    glow.addColorStop(0, beat > 0.35 ? `${theme.horizon}44` : `${theme.horizon}30`);
    glow.addColorStop(0.5, `${theme.primary}16`);
    glow.addColorStop(1, 'transparent');
    ctx.fillStyle = glow;
    ctx.fillRect(0, 0, viewW, viewH);

    // Subtle parallax stars/data motes across upper canvas
    ctx.fillStyle = `${theme.primary}55`;
    const starScroll = game.worldScroll * 0.06;
    for (let i = 0; i < 34; i++) {
      const seed = i * 97.31;
      const sx = (((seed * 19.7 - starScroll) % (viewW + 60)) + viewW + 60) % (viewW + 60) - 30;
      const sy = ((seed * 31.1) % Math.max(120, horizonY - 40));
      const sz = i % 3 === 0 ? 2.4 : 1.4;
      ctx.fillRect(sx, sy, sz, sz);
    }

    // Distant wireframe cyber skyline (real = futuristic cyan city; virtual = fractured red digital city)
    this.drawSkyline(
      ctx,
      game.worldScroll * 0.14,
      horizonY,
      viewW,
      theme,
      beat,
      game.riftAbilities.dimension && game.dimension === 'virtual',
      game.elapsedTime,
      game.save.reducedMotion,
    );

    // Perspective cyber grid extending below ground to the very bottom of the viewport
    ctx.save();
    ctx.strokeStyle = theme.grid;
    ctx.lineWidth = 1 + beat * 0.65;
    ctx.globalAlpha = 0.88 + beat * 0.12;

    // Horizontal perspective lines
    const gridBottom = viewH + 20;
    for (let i = 1; i <= 9; i++) {
      const t = i / 9;
      const y = horizonY + t * t * Math.max(220, gridBottom - horizonY);
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(viewW, y);
      ctx.stroke();
    }

    // Vertical scrolling perspective lines
    const spacing = 84;
    const shift = (game.worldScroll * 0.65) % spacing;
    const vanishX = viewW * 0.45;
    for (let x = -spacing * 3 - shift; x < viewW + spacing * 3; x += spacing) {
      ctx.beginPath();
      ctx.moveTo(x, horizonY);
      const bottomX = vanishX + (x - vanishX) * 2.25;
      ctx.lineTo(bottomX, gridBottom);
      ctx.stroke();
    }
    ctx.restore();
  }

  private drawSkyline(
    ctx: CanvasRenderingContext2D,
    scroll: number,
    horizonY: number,
    viewW: number,
    theme: ThemePalette,
    beat: number,
    isVirtualDim = false,
    elapsed = 0,
    reducedMotion = false,
  ): void {
    const blockW = 72;
    const startIdx = Math.floor(scroll / blockW) - 1;
    const count = Math.ceil(viewW / blockW) + 3;

    ctx.save();
    ctx.fillStyle = isVirtualDim ? 'rgba(34, 8, 22, 0.64)' : 'rgba(10, 14, 32, 0.58)';
    ctx.strokeStyle = isVirtualDim ? 'rgba(255, 42, 95, 0.34)' : `${theme.primary}28`;
    ctx.lineWidth = 1.2;

    for (let i = 0; i < count; i++) {
      const idx = startIdx + i;
      const x = idx * blockW - scroll;
      const hHash = Math.abs(Math.sin(idx * 12.9898) * 43758.5453) % 1;
      const bH = 38 + hHash * 120;
      const bW = blockW - 10;
      const y = horizonY - bH;

      if (isVirtualDim) {
        // Fractured digital towers with split upper slice
        const splitY = y + bH * 0.38;
        const shift = reducedMotion ? 3 : Math.sin(elapsed * 6 + idx) * 5;
        ctx.fillRect(x, splitY, bW, bH - (splitY - y));
        ctx.strokeRect(x + 0.5, splitY + 0.5, bW - 1, bH - (splitY - y));
        ctx.fillRect(x + shift, y, bW - 4, splitY - y - 4);
        ctx.strokeRect(x + shift + 0.5, y + 0.5, bW - 5, splitY - y - 4);
      } else {
        ctx.fillRect(x, y, bW, bH);
        ctx.strokeRect(x + 0.5, y + 0.5, bW - 1, bH);
      }

      if (hHash > 0.52) {
        ctx.fillStyle = beat > 0.35 ? `${theme.secondary}88` : `${theme.secondary}44`;
        ctx.fillRect(x + 8, y + 10, bW - 16, 3);
        ctx.fillStyle = isVirtualDim ? 'rgba(34, 8, 22, 0.64)' : 'rgba(10, 14, 32, 0.58)';
      }
    }

    // Subtle vertical data streams in virtual dimension (kept behind foreground so obstacles stay crisp)
    if (isVirtualDim && !reducedMotion) {
      ctx.fillStyle = 'rgba(255, 42, 95, 0.16)';
      for (let s = 0; s < 10; s++) {
        const sx = ((s * 97 + scroll * 0.4) % (viewW + 40)) - 20;
        const sy = ((elapsed * (70 + (s % 3) * 28) + s * 53) % Math.max(80, horizonY - 20));
        ctx.fillRect(sx, sy, 2, 26);
      }
    }
    ctx.restore();
  }

  private drawRiftScreenFx(
    ctx: CanvasRenderingContext2D,
    game: NeonRunnerGame,
    viewW: number,
    viewH: number,
  ): void {
    const reduced = game.save.reducedMotion;

    // Subtle dynamic scanlines in virtual dimension (low alpha so readability stays 100%)
    if (game.riftAbilities.dimension && game.dimension === 'virtual' && !reduced) {
      ctx.save();
      ctx.fillStyle = 'rgba(255, 42, 95, 0.045)';
      const offset = Math.floor(game.elapsedTime * 36) % 8;
      for (let y = offset; y < viewH; y += 8) {
        ctx.fillRect(0, y, viewW, 1.5);
      }
      ctx.restore();
    }

    // Dimension switch space-tear & RGB chromatic split
    if (game.dimFlashTimer > 0) {
      const t = game.dimFlashTimer / 0.28;
      const color = game.dimension === 'virtual' ? RIFT.VIRTUAL_COLOR : RIFT.REAL_COLOR;
      ctx.save();
      ctx.globalAlpha = t * (reduced ? 0.12 : 0.26);
      ctx.fillStyle = color;
      ctx.fillRect(0, 0, viewW, viewH);

      if (!reduced) {
        // Space tear jagged rift line sweeping outward from player X
        const tearX = WORLD.PLAYER_X + 16 + (1 - t) * 140;
        ctx.globalAlpha = t * 0.85;
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.moveTo(tearX, 0);
        for (let y = 40; y <= viewH; y += 40) {
          ctx.lineTo(tearX + Math.sin(y * 0.18 + game.elapsedTime * 30) * 14, y);
        }
        ctx.stroke();

        // RGB chromatic aberration strips
        ctx.globalAlpha = t * 0.24;
        ctx.fillStyle = '#00f0ff';
        ctx.fillRect(0, viewH * 0.22, viewW, 5);
        ctx.fillStyle = '#ff2a5f';
        ctx.fillRect(0, viewH * 0.22 + 5, viewW, 5);
        ctx.fillStyle = '#00f0ff';
        ctx.fillRect(0, viewH * 0.72, viewW, 4);
        ctx.fillStyle = '#ff2a5f';
        ctx.fillRect(0, viewH * 0.72 - 4, viewW, 4);
      }
      ctx.restore();
    }

    // Gravity flip horizontal distortion wave
    if (game.gravityWaveTimer > 0 && !reduced) {
      const t = game.gravityWaveTimer / 0.28;
      const waveY = game.gravityDir === -1 ? viewH * t : viewH * (1 - t);
      ctx.save();
      ctx.globalAlpha = t * 0.55;
      ctx.strokeStyle = game.gravityDir === -1 ? '#d473ff' : '#00f0ff';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(0, waveY);
      ctx.lineTo(viewW, waveY);
      ctx.stroke();
      ctx.restore();
    }
  }

  private drawGhostHazard(ctx: CanvasRenderingContext2D, h: Hazard): void {
    const color = h.dimension === 'virtual' ? RIFT.VIRTUAL_COLOR : RIFT.REAL_COLOR;
    ctx.save();
    ctx.globalAlpha = 0.26;
    ctx.strokeStyle = color;
    ctx.fillStyle = `${color}18`;
    ctx.lineWidth = 1.6;
    ctx.setLineDash([6, 5]);
    ctx.fillRect(h.x, h.y, h.w, h.h);
    ctx.strokeRect(h.x + 1, h.y + 1, h.w - 2, h.h - 2);
    ctx.setLineDash([]);
    ctx.restore();
  }

  private drawGhostOrb(ctx: CanvasRenderingContext2D, o: EnergyOrb): void {
    const color = o.dimension === 'virtual' ? RIFT.VIRTUAL_COLOR : RIFT.REAL_COLOR;
    ctx.save();
    ctx.globalAlpha = 0.28;
    ctx.strokeStyle = color;
    ctx.lineWidth = 1.5;
    ctx.setLineDash([4, 3]);
    ctx.beginPath();
    ctx.arc(o.x, o.y, o.radius - 1, 0, Math.PI * 2);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.restore();
  }

  private drawSpeedLines(
    ctx: CanvasRenderingContext2D,
    game: NeonRunnerGame,
    theme: ThemePalette,
    viewW: number,
  ): void {
    const intensity = Math.min(1, (game.speed - 380) / (PHYSICS.MAX_SPEED - 380));
    ctx.save();
    ctx.strokeStyle = theme.primary;
    ctx.globalAlpha = 0.08 + intensity * 0.16;
    ctx.lineWidth = 1.5;

    for (let i = 0; i < 8; i++) {
      const seed = i * 173.7;
      const len = 60 + intensity * 110;
      const x =
        viewW - ((((game.worldScroll * (1.35 + (i % 3) * 0.25) + seed * 11) % (viewW + len + 120))) - 60);
      const y = 36 + ((seed * 13) % (WORLD.GROUND_Y - 70));
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.lineTo(x + len, y);
      ctx.stroke();
    }
    ctx.restore();
  }

  private drawPlatform(
    ctx: CanvasRenderingContext2D,
    p: Platform,
    theme: ThemePalette,
    worldScroll: number,
    activeDimension: 'real' | 'virtual' = 'real',
    elapsedTime = 0,
  ): void {
    ctx.save();
    const isGhost = !isEntityActiveInDimension(p.dimension, activeDimension);
    if (isGhost) {
      const ghostColor = p.dimension === 'virtual' ? RIFT.VIRTUAL_COLOR : RIFT.REAL_COLOR;
      ctx.globalAlpha = 0.28;
      ctx.fillStyle = `${ghostColor}16`;
      ctx.fillRect(p.x, p.y, p.w, p.h);
      ctx.strokeStyle = ghostColor;
      ctx.lineWidth = 1.8;
      ctx.setLineDash([7, 5]);
      ctx.strokeRect(p.x + 1, p.y + 1, p.w - 2, p.h - 2);
      ctx.setLineDash([]);
      ctx.restore();
      return;
    }

    const edgeColor =
      p.dimension === 'virtual'
        ? RIFT.VIRTUAL_COLOR
        : p.dimension === 'real'
          ? RIFT.REAL_COLOR
          : p.ceiling
            ? '#d473ff'
            : theme.primary;

    if (p.oneWay) {
      // Floating hologram rail: unified with active difficulty theme color
      ctx.fillStyle = theme.bgTop;
      ctx.globalAlpha = 0.85;
      ctx.fillRect(p.x, p.y, p.w, p.h);
      ctx.fillStyle = `${edgeColor}33`;
      ctx.fillRect(p.x, p.y, p.w, p.h);
      ctx.globalAlpha = 1;

      ctx.fillStyle = `${edgeColor}38`;
      ctx.fillRect(p.x - 2, p.y - 3, p.w + 4, 10);
      ctx.fillStyle = edgeColor;
      ctx.fillRect(p.x, p.y, p.w, 4);

      ctx.strokeStyle = `${edgeColor}aa`;
      ctx.lineWidth = 1.5;
      ctx.setLineDash([10, 8]);
      ctx.beginPath();
      ctx.moveTo(p.x + 6, p.y + p.h - 2);
      ctx.lineTo(p.x + p.w - 6, p.y + p.h - 2);
      ctx.stroke();
      ctx.setLineDash([]);

      ctx.fillStyle = edgeColor;
      ctx.fillRect(p.x, p.y, 4, p.h);
      ctx.fillRect(p.x + p.w - 4, p.y, 4, p.h);
    } else {
      const bodyGrad = ctx.createLinearGradient(0, p.y, 0, p.y + p.h);
      bodyGrad.addColorStop(0, theme.bgBottom);
      bodyGrad.addColorStop(1, theme.bgTop);
      ctx.fillStyle = bodyGrad;
      ctx.fillRect(p.x, p.y, p.w, p.h);

      // Shape/texture distinction: virtual dimension uses grid-dot matrix; real/standard uses diagonal tech hatch
      ctx.save();
      ctx.beginPath();
      ctx.rect(p.x, p.y + 4, p.w, p.h - 8);
      ctx.clip();
      if (p.dimension === 'virtual') {
        ctx.fillStyle = `${edgeColor}44`;
        const step = 20;
        const offset = worldScroll % step;
        for (let gx = p.x - offset; gx < p.x + p.w; gx += step) {
          for (let gy = p.y + 12; gy < p.y + p.h - 6; gy += 14) {
            ctx.fillRect(gx, gy, 3, 3);
          }
        }
      } else {
        ctx.strokeStyle = `${edgeColor}26`;
        ctx.lineWidth = 1;
        const step = 36;
        const offset = worldScroll % step;
        for (let gx = p.x - offset - p.h; gx < p.x + p.w + p.h; gx += step) {
          ctx.beginPath();
          ctx.moveTo(gx, p.y + p.h);
          ctx.lineTo(gx + 26, p.y + 4);
          ctx.stroke();
        }
      }
      ctx.restore();

      // Active running surface highlight (bottom edge for ceiling tracks, top edge for ground decks)
      const surfaceY = p.ceiling ? p.y + p.h - 4 : p.y;
      ctx.fillStyle = `${edgeColor}33`;
      ctx.fillRect(p.x, surfaceY - 3, p.w, 10);
      ctx.fillStyle = edgeColor;
      ctx.fillRect(p.x, surfaceY, p.w, 4);

      // Collapsible track warning pulse & countdown bar
      if (p.collapsible) {
        const ratio = Math.max(0, Math.min(1, (p.collapseTimer ?? RIFT.COLLAPSE_WARN_TIME) / RIFT.COLLAPSE_WARN_TIME));
        const warnFlash = ratio < 0.99 ? 0.55 + Math.sin(elapsedTime * 28) * 0.45 : 0.45;
        ctx.fillStyle = `rgba(255, 196, 61, ${warnFlash * 0.35})`;
        ctx.fillRect(p.x, p.y, p.w, p.h);
        ctx.fillStyle = '#ffc43d';
        ctx.fillRect(p.x, surfaceY, p.w * ratio, 4);
      }

      ctx.fillStyle = theme.secondary;
      ctx.fillRect(p.x, p.y, 3, p.h * 0.65);
      ctx.fillRect(p.x + p.w - 3, p.y, 3, p.h * 0.65);
    }
    ctx.restore();
  }

  private drawOrb(ctx: CanvasRenderingContext2D, o: EnergyOrb, theme: ThemePalette, time: number): void {
    const pulse = 1 + Math.sin(time * 7 + o.id) * 0.12;
    const r = o.radius * pulse;

    ctx.save();
    ctx.translate(o.x, o.y);

    // Outer halo
    ctx.fillStyle = `${theme.orb}2b`;
    ctx.beginPath();
    ctx.arc(0, 0, r * 1.7, 0, Math.PI * 2);
    ctx.fill();

    // Rotating neon diamond (outer halo already provides glow without shadowBlur)
    ctx.rotate(Math.PI / 4 + Math.sin(time * 3 + o.id) * 0.15);
    ctx.fillStyle = theme.orb;
    ctx.fillRect(-r * 0.72, -r * 0.72, r * 1.44, r * 1.44);

    // White hot core
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(-r * 0.3, -r * 0.3, r * 0.6, r * 0.6);

    ctx.restore();
  }

  private drawHazard(ctx: CanvasRenderingContext2D, h: Hazard, theme: ThemePalette, time: number): void {
    ctx.save();
    // Lightweight soft glow backdrop instead of per-hazard shadowBlur
    ctx.fillStyle = `${theme.hazard}24`;
    ctx.fillRect(h.x - 4, h.y - 4, h.w + 8, h.h + 8);

    if (h.kind === 'spike') {
      ctx.fillStyle = '#240814';
      ctx.strokeStyle = theme.hazard;
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.moveTo(h.x + h.w / 2, h.y);
      ctx.lineTo(h.x + h.w, h.y + h.h);
      ctx.lineTo(h.x, h.y + h.h);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();

      // Inner neon core triangle
      ctx.shadowBlur = 0;
      ctx.fillStyle = '#ffbfd1';
      ctx.beginPath();
      ctx.moveTo(h.x + h.w / 2, h.y + h.h * 0.32);
      ctx.lineTo(h.x + h.w * 0.72, h.y + h.h - 4);
      ctx.lineTo(h.x + h.w * 0.28, h.y + h.h - 4);
      ctx.closePath();
      ctx.fill();
    } else if (h.kind === 'barrier') {
      ctx.fillStyle = '#250918';
      ctx.strokeStyle = theme.hazard;
      ctx.lineWidth = 2.5;
      ctx.fillRect(h.x, h.y, h.w, h.h);
      ctx.strokeRect(h.x, h.y, h.w, h.h);

      // Diagonal hazard stripes
      ctx.shadowBlur = 0;
      ctx.strokeStyle = `${theme.hazard}bb`;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(h.x + 6, h.y + h.h - 6);
      ctx.lineTo(h.x + h.w - 6, h.y + 6);
      ctx.moveTo(h.x + 6, h.y + h.h * 0.45);
      ctx.lineTo(h.x + h.w * 0.55, h.y + 6);
      ctx.stroke();

      // Top pulsing beacon
      const alpha = 0.6 + Math.sin(time * 10 + h.id) * 0.4;
      ctx.fillStyle = `rgba(255, 255, 255, ${alpha})`;
      ctx.fillRect(h.x + 6, h.y + 2, h.w - 12, 3);
    } else if (h.kind === 'laser_low') {
      // Overhead plasma laser gate: clearly floating above ground so players read "SLIDE!"
      const pulse = 0.8 + Math.sin(time * 18) * 0.2;
      ctx.fillStyle = `${theme.hazard}38`;
      ctx.fillRect(h.x, h.y, h.w, h.h);

      // Emitter caps on left & right
      ctx.fillStyle = '#260b18';
      ctx.strokeStyle = theme.hazard;
      ctx.lineWidth = 2;
      ctx.fillRect(h.x, h.y - 2, 10, h.h + 4);
      ctx.strokeRect(h.x, h.y - 2, 10, h.h + 4);
      ctx.fillRect(h.x + h.w - 10, h.y - 2, 10, h.h + 4);
      ctx.strokeRect(h.x + h.w - 10, h.y - 2, 10, h.h + 4);

      // Double horizontal plasma beams
      ctx.fillStyle = theme.hazard;
      ctx.globalAlpha = pulse;
      ctx.fillRect(h.x + 8, h.y + 5, h.w - 16, 6);
      ctx.fillRect(h.x + 8, h.y + h.h - 11, h.w - 16, 6);

      ctx.shadowBlur = 0;
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(h.x + 10, h.y + 7, h.w - 20, 2);
      ctx.fillRect(h.x + 10, h.y + h.h - 9, h.w - 20, 2);
    } else if (h.kind === 'saw') {
      // Ground-mounted circular saw with spinning teeth.
      const cx = h.x + h.w / 2;
      const cy = h.y + h.h / 2;
      const r = h.h / 2;
      ctx.save();
      ctx.translate(cx, cy);
      ctx.rotate(time * 9 + h.id);
      ctx.fillStyle = '#2a0714';
      ctx.strokeStyle = theme.hazard;
      ctx.lineWidth = 2;
      ctx.beginPath();
      for (let i = 0; i < 16; i++) {
        const angle = (i / 16) * Math.PI * 2;
        const radius = i % 2 === 0 ? r : r * 0.72;
        const px = Math.cos(angle) * radius;
        const py = Math.sin(angle) * radius;
        if (i === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#ffbfd1';
      ctx.beginPath();
      ctx.arc(0, 0, r * 0.22, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    } else if (h.kind === 'flame_vent') {
      // Floor vent with flickering plasma flame column.
      const flicker = 0.85 + Math.sin(time * 16 + h.id) * 0.15;
      ctx.fillStyle = '#210913';
      ctx.strokeStyle = theme.hazard;
      ctx.lineWidth = 2;
      ctx.fillRect(h.x, h.y + h.h - 10, h.w, 10);
      ctx.strokeRect(h.x, h.y + h.h - 10, h.w, 10);
      ctx.fillStyle = `${theme.hazard}cc`;
      ctx.beginPath();
      ctx.moveTo(h.x + 5, h.y + h.h - 10);
      ctx.quadraticCurveTo(h.x + h.w * 0.16, h.y + h.h * 0.36, h.x + h.w * 0.44, h.y + 2);
      ctx.quadraticCurveTo(h.x + h.w * 0.62, h.y + h.h * 0.45 * flicker, h.x + h.w - 5, h.y + h.h - 10);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = '#fff2b0';
      ctx.beginPath();
      ctx.moveTo(h.x + 11, h.y + h.h - 11);
      ctx.quadraticCurveTo(h.x + h.w * 0.44, h.y + h.h * 0.34, h.x + h.w * 0.52, h.y + h.h * 0.28);
      ctx.quadraticCurveTo(h.x + h.w * 0.64, h.y + h.h * 0.65, h.x + h.w - 11, h.y + h.h - 11);
      ctx.closePath();
      ctx.fill();
    } else if (h.kind === 'tesla') {
      // Overhead twin-coil arc gate: slide under the crackling beam.
      const pulse = 0.65 + Math.sin(time * 22 + h.id) * 0.35;
      // Suspended feed cables make the overhead slide lane readable at a glance.
      ctx.save();
      ctx.strokeStyle = theme.hazard;
      ctx.globalAlpha = 0.45;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(h.x + 5.5, h.y - 4000);
      ctx.lineTo(h.x + 5.5, h.y + 4);
      ctx.moveTo(h.x + h.w - 5.5, h.y - 4000);
      ctx.lineTo(h.x + h.w - 5.5, h.y + 4);
      ctx.stroke();
      ctx.restore();

      ctx.fillStyle = '#260b18';
      ctx.strokeStyle = theme.hazard;
      ctx.lineWidth = 2;
      ctx.fillRect(h.x, h.y + 2, 11, h.h - 4);
      ctx.strokeRect(h.x, h.y + 2, 11, h.h - 4);
      ctx.fillRect(h.x + h.w - 11, h.y + 2, 11, h.h - 4);
      ctx.strokeRect(h.x + h.w - 11, h.y + 2, 11, h.h - 4);
      ctx.globalAlpha = pulse;
      ctx.strokeStyle = theme.hazard;
      ctx.lineWidth = 2.4;
      for (let strand = 0; strand < 2; strand++) {
        ctx.beginPath();
        const steps = 7;
        for (let i = 0; i <= steps; i++) {
          const t = i / steps;
          const x = h.x + 11 + (h.w - 22) * t;
          const jitter = i === 0 || i === steps ? 0 : Math.sin(time * 37 + h.id + i * 2.7 + strand * 1.8) * 6;
          const y = h.y + h.h / 2 + (strand === 0 ? -4 : 4) + jitter;
          if (i === 0) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        }
        ctx.stroke();
      }
      ctx.globalAlpha = 1;
      ctx.fillStyle = '#ffffff';
      ctx.beginPath();
      ctx.arc(h.x + 5.5, h.y + h.h / 2, 2.6, 0, Math.PI * 2);
      ctx.arc(h.x + h.w - 5.5, h.y + h.h / 2, 2.6, 0, Math.PI * 2);
      ctx.fill();
    } else if (h.kind === 'pendulum') {
      // Ceiling-tethered spiked weight swinging above a slide lane.
      const cx = h.x + h.w / 2;
      const cy = h.y + h.h / 2;
      // The tether reaches the top of the playfield instead of stopping in mid-air.
      ctx.save();
      ctx.strokeStyle = theme.hazard;
      ctx.globalAlpha = 0.6;
      ctx.lineWidth = 2;
      ctx.setLineDash([7, 6]);
      ctx.beginPath();
      ctx.moveTo(cx, h.y - 4000);
      ctx.lineTo(cx, cy - h.h * 0.34);
      ctx.stroke();
      ctx.restore();

      ctx.fillStyle = '#260b18';
      ctx.strokeStyle = theme.hazard;
      ctx.lineWidth = 2.4;
      ctx.beginPath();
      ctx.arc(cx, cy, h.w * 0.42, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(cx - 7, h.y);
      ctx.lineTo(cx, h.y + 5);
      ctx.lineTo(cx + 7, h.y);
      ctx.stroke();
      ctx.fillStyle = '#ffffff';
      ctx.beginPath();
      ctx.arc(cx, cy, 3, 0, Math.PI * 2);
      ctx.fill();
    } else {
      // Hovering geometric security drone
      const cx = h.x + h.w / 2;
      const cy = h.y + h.h / 2;
      ctx.fillStyle = '#220918';
      ctx.strokeStyle = theme.hazard;
      ctx.lineWidth = 2.2;
      ctx.beginPath();
      ctx.moveTo(h.x, cy);
      ctx.lineTo(cx - 6, h.y);
      ctx.lineTo(h.x + h.w, cy);
      ctx.lineTo(cx - 6, h.y + h.h);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();

      // Glowing scanner eye facing left toward the runner
      ctx.shadowBlur = 0;
      ctx.fillStyle = '#ffffff';
      ctx.beginPath();
      ctx.arc(h.x + 12, cy, 4, 0, Math.PI * 2);
      ctx.fill();
    }

    ctx.restore();
  }

  private drawAfterimages(ctx: CanvasRenderingContext2D, game: NeonRunnerGame, theme: ThemePalette): void {
    const skin = game.getEquippedSkin();
    const colors = resolveSkinColors(skin, theme);

    for (const img of game.afterimages) {
      const cx = img.x + img.w * 0.5;
      const yTop = img.y - img.h;
      const drawSilhouette = (ox: number, oy: number): void => {
        ctx.beginPath();
        if (img.sliding) {
          // Reclined sliding humanoid ghost
          ctx.arc(img.x + 12 + ox, yTop + 8 + oy, 6, 0, Math.PI * 2);
          ctx.roundRect(img.x + 10 + ox, yTop + 12 + oy, img.w - 14, 11, 4);
        } else {
          // Upright running humanoid ghost
          ctx.arc(cx + 3 + ox, yTop + 8 + oy, 6.5, 0, Math.PI * 2);
          ctx.roundRect(cx - 7 + ox, yTop + 15 + oy, 15, 20, 4);
          ctx.rect(cx - 6 + ox, yTop + 34 + oy, 4, 16);
          ctx.rect(cx + 2 + ox, yTop + 34 + oy, 4, 16);
        }
      };

      ctx.save();
      if (skin.trailStyle === 'dual' || skin.trailStyle === 'apex') {
        ctx.globalAlpha = Math.max(0, img.alpha * 0.34);
        ctx.fillStyle = colors.secondary;
        drawSilhouette(-7, -2);
        ctx.fill();
      }
      if (skin.trailStyle === 'apex') {
        ctx.globalAlpha = Math.max(0, img.alpha * 0.28);
        ctx.fillStyle = colors.visor;
        drawSilhouette(-13, 1);
        ctx.fill();
      }
      if (skin.trailStyle === 'holo') {
        ctx.globalAlpha = Math.max(0, img.alpha * 0.65);
        ctx.strokeStyle = colors.primary;
        ctx.lineWidth = 1.4;
        drawSilhouette(0, 0);
        ctx.stroke();
      } else {
        ctx.globalAlpha = Math.max(0, img.alpha * 0.42);
        ctx.fillStyle = colors.primary;
        drawSilhouette(0, 0);
        ctx.fill();
      }
      ctx.restore();
    }
  }

  private drawPlayer(ctx: CanvasRenderingContext2D, game: NeonRunnerGame, theme: ThemePalette): void {
    const p = game.player;
    const rect = game.getPlayerVisualRect();
    const isInverted = game.gravityDir === -1;
    const footX = rect.x + rect.w / 2;
    const footY = isInverted ? rect.y : rect.y + rect.h;
    const skin = game.getEquippedSkin();
    const colors = resolveSkinColors(skin, theme);

    // Brief invulnerability blink right after Neon Shield absorbs a hit
    if (game.invulnTimer > 0 && Math.floor(game.elapsedTime * 22) % 2 === 0) {
      return;
    }

    ctx.save();
    ctx.translate(footX, footY);
    if (game.gravityFlipAnim > 0 && !game.save.reducedMotion) {
      ctx.rotate(game.gravityFlipAnim * Math.PI * (isInverted ? -1 : 1));
    }
    ctx.scale(p.squashX, isInverted ? -p.squashY : p.squashY);

    // Subtle run-cycle bob when grounded & standing
    const bob = p.grounded && !p.sliding ? Math.sin(p.runCycle * 2) * 2.2 : 0;
    ctx.translate(0, bob);

    const hw = rect.w / 2;
    const h = rect.h;

    ctx.shadowColor = colors.primary;
    ctx.shadowBlur = 16;

    if (p.sliding) {
      // Articulated low parkour slide humanoid (matches cutscene protagonist_cyber)
      const flutter = Math.sin(game.elapsedTime * 28) * 2.5;
      ctx.shadowBlur = 10;

      // Flowing energy scarf behind reclined neck
      ctx.strokeStyle = colors.secondary;
      ctx.lineWidth = 3.2;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(-10, -14);
      ctx.quadraticCurveTo(-22, -16 + flutter, -30 - skin.tier * 2, -11 - flutter * 0.7);
      ctx.stroke();

      // Rear bracing arm + trailing bent leg
      ctx.shadowBlur = 0;
      ctx.strokeStyle = colors.secondary;
      ctx.lineWidth = 3.6;
      ctx.lineJoin = 'round';
      ctx.beginPath();
      ctx.moveTo(-9, -11);
      ctx.lineTo(-16, -2);
      ctx.moveTo(2, -7);
      ctx.lineTo(-4, -2);
      ctx.lineTo(8, -2);
      ctx.stroke();

      // Reclining cyber jacket torso
      ctx.save();
      ctx.translate(-2, -10);
      ctx.rotate(-0.52);
      ctx.fillStyle = colors.bodyFill;
      ctx.strokeStyle = colors.primary;
      ctx.lineWidth = 2.2;
      ctx.beginPath();
      ctx.roundRect(-11, -6, 20, 12, 4);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = colors.secondary;
      ctx.fillRect(-7, -2, 12, 3);
      ctx.restore();

      // Extended front kicking leg (sliding low across ground)
      ctx.strokeStyle = colors.primary;
      ctx.lineWidth = 4.2;
      ctx.beginPath();
      ctx.moveTo(2, -6);
      ctx.lineTo(14, -4);
      ctx.lineTo(hw - 1, -2);
      ctx.stroke();

      // Humanoid head + cyber visor
      const headX = -11;
      const headY = -18;
      ctx.fillStyle = colors.bodyFill;
      ctx.strokeStyle = colors.primary;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(headX, headY, 7, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      // Hair / helmet crest + glowing visor
      ctx.fillStyle = colors.secondary;
      ctx.beginPath();
      ctx.arc(headX - 1, headY - 1.5, 6.5, Math.PI * 1.05, Math.PI * 1.9);
      ctx.fill();
      ctx.fillStyle = colors.visor;
      ctx.fillRect(headX + 1, headY - 2, 6.5, 3.6);

      // Skin-specific tier slide FX (purely visual)
      if (skin.tier >= 1) {
        const flicker = Math.sin(game.elapsedTime * 36) * 3;
        ctx.strokeStyle = colors.secondary;
        ctx.lineWidth = skin.tier >= 4 ? 2.4 : 1.8;
        ctx.beginPath();
        ctx.moveTo(-hw - 2, -h * 0.55);
        ctx.lineTo(-hw - 10 - skin.tier * 3, -h * 0.55 + flicker);
        ctx.lineTo(-hw - 16 - skin.tier * 4, -h * 0.2);
        ctx.stroke();
      }
      if (skin.tier >= 3) {
        ctx.strokeStyle = colors.primary;
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(-hw - 6, -2);
        ctx.lineTo(hw + 4, -2);
        ctx.stroke();
      }
      if (skin.tier >= 4) {
        ctx.save();
        ctx.setLineDash([6, 4]);
        ctx.strokeStyle = skin.id === 'apex' ? colors.visor : colors.secondary;
        ctx.lineWidth = 1.6;
        ctx.strokeRect(-hw - 4, -h - 4, rect.w + 8, h + 6);
        ctx.restore();
      }
    } else {
      // Articulated humanoid cyber-runner (seamless visual match with cutscene protagonist_cyber)
      const lean = p.grounded ? 3.5 : Math.max(-3, Math.min(6, p.vy * 0.007));
      const stridePhase = p.runCycle * 1.15;
      const swing = p.grounded ? Math.sin(stridePhase) : 0.75;
      const oppSwing = p.grounded ? Math.sin(stridePhase + Math.PI) : -0.65;
      const flutter = Math.sin(game.elapsedTime * 22) * 3;

      // Skin-specific rear wings / halo / thruster accents (purely visual, zero hitbox change)
      if (skin.id === 'volt' || skin.id === 'emerald' || skin.id === 'crimson' || skin.id === 'frost' || skin.id === 'ghost') {
        ctx.save();
        ctx.strokeStyle = colors.secondary;
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(-8 + lean * 0.5, -h + 15);
        ctx.lineTo(-19, -h + (skin.id === 'volt' || skin.id === 'emerald' ? 7 : 20));
        ctx.lineTo(-9, -h + 29);
        ctx.stroke();
        ctx.restore();
      } else if (skin.id === 'solar') {
        ctx.save();
        ctx.strokeStyle = colors.secondary;
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(-3 + lean, -h - 2);
        ctx.lineTo(4 + lean, -h - 8);
        ctx.lineTo(10 + lean, -h - 1);
        ctx.stroke();
        ctx.restore();
      } else if (skin.id === 'apex') {
        const wingFlare = !p.grounded ? 7 : Math.sin(game.elapsedTime * 10) * 2.5;
        ctx.save();
        ctx.strokeStyle = colors.secondary;
        ctx.lineWidth = 2.2;
        ctx.beginPath();
        ctx.moveTo(-8 + lean * 0.5, -h + 13);
        ctx.lineTo(-24 - wingFlare, -h - 2 - wingFlare * 0.5);
        ctx.lineTo(-14, -h + 25);
        ctx.stroke();
        ctx.strokeStyle = colors.visor;
        ctx.lineWidth = 1.8;
        ctx.beginPath();
        ctx.moveTo(-7 + lean * 0.4, -h + 22);
        ctx.lineTo(-21 - wingFlare * 0.7, -h + 31);
        ctx.lineTo(-9, -h + 36);
        ctx.stroke();
        ctx.restore();
      }

      if (!p.grounded && p.vy * game.gravityDir < -60 && skin.tier >= 3) {
        ctx.save();
        ctx.fillStyle = colors.secondary;
        ctx.globalAlpha = 0.8;
        ctx.beginPath();
        ctx.moveTo(-6, 0);
        ctx.lineTo(6, 0);
        ctx.lineTo(0, 12 + skin.tier * 2.5 + Math.sin(game.elapsedTime * 40) * 3);
        ctx.closePath();
        ctx.fill();
        ctx.restore();
      }

      const hipX = -1;
      const hipY = -19;
      const shoulderX = 1 + lean * 0.7;
      const shoulderY = -36;
      const headX = 3 + lean * 0.9;
      const headY = -44.5;

      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';

      // Flowing neon scarf behind neck (signature silhouette from cutscene)
      ctx.shadowBlur = 8;
      ctx.strokeStyle = colors.secondary;
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(shoulderX - 3, shoulderY + 1);
      ctx.quadraticCurveTo(shoulderX - 13, shoulderY - 2 + flutter, shoulderX - 22, shoulderY + 4 - flutter * 0.6);
      ctx.stroke();

      // Back arm & back leg (darker secondary depth)
      ctx.shadowBlur = 0;
      ctx.strokeStyle = colors.secondary;
      ctx.lineWidth = 3.6;
      // Back leg
      const backKneeX = hipX + oppSwing * 7;
      const backKneeY = hipY + 9 - Math.max(0, oppSwing) * 2.5;
      const backFootX = backKneeX + oppSwing * 5 - 3;
      const backFootY = p.grounded ? -1 : hipY + 15 + oppSwing * 3;
      ctx.beginPath();
      ctx.moveTo(hipX, hipY);
      ctx.lineTo(backKneeX, backKneeY);
      ctx.lineTo(backFootX, Math.min(-1, backFootY));
      ctx.stroke();
      // Back arm
      ctx.lineWidth = 3.2;
      ctx.beginPath();
      ctx.moveTo(shoulderX, shoulderY + 2);
      ctx.lineTo(shoulderX + swing * 6 - 2, shoulderY + 10);
      ctx.lineTo(shoulderX + swing * 11, shoulderY + 7);
      ctx.stroke();

      // Humanoid Cyber Jacket Torso
      ctx.shadowColor = colors.primary;
      ctx.shadowBlur = 10;
      ctx.fillStyle = colors.bodyFill;
      ctx.strokeStyle = colors.primary;
      ctx.lineWidth = 2.2;
      ctx.beginPath();
      ctx.moveTo(shoulderX - 7, shoulderY - 1);
      ctx.lineTo(shoulderX + 8, shoulderY + 1);
      ctx.lineTo(hipX + 6, hipY + 2);
      ctx.lineTo(hipX - 6, hipY + 2);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();

      // Glowing chest core / jacket energy strip
      ctx.shadowBlur = 0;
      ctx.fillStyle = colors.secondary;
      if (skin.id === 'ghost') {
        ctx.fillRect(shoulderX - 4, shoulderY + 4, 8, 2);
        ctx.fillRect(shoulderX - 4, shoulderY + 9, 8, 2);
        ctx.fillRect(shoulderX - 3, shoulderY + 14, 6, 2);
      } else {
        ctx.fillRect(shoulderX - 2, shoulderY + 4, 4, 12);
      }

      // Front leg (bright primary contour)
      ctx.strokeStyle = colors.primary;
      ctx.lineWidth = 4;
      const frontKneeX = hipX + swing * 8 + 1;
      const frontKneeY = hipY + 9 - Math.max(0, swing) * 3;
      const frontFootX = frontKneeX + swing * 5 - 2;
      const frontFootY = p.grounded ? -1 : hipY + 15 - swing * 3;
      ctx.beginPath();
      ctx.moveTo(hipX + 1, hipY);
      ctx.lineTo(frontKneeX, frontKneeY);
      ctx.lineTo(frontFootX, Math.min(-1, frontFootY));
      ctx.stroke();

      // Front pumping arm
      ctx.strokeStyle = colors.primary;
      ctx.lineWidth = 3.4;
      ctx.beginPath();
      ctx.moveTo(shoulderX + 2, shoulderY + 3);
      ctx.lineTo(shoulderX + oppSwing * 6 + 3, shoulderY + 10);
      ctx.lineTo(shoulderX + oppSwing * 10 + 6, shoulderY + 6);
      ctx.stroke();

      // Humanoid Head + Cyber Hair/Helmet + Glowing Visor
      ctx.fillStyle = colors.bodyFill;
      ctx.strokeStyle = colors.primary;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(headX, headY, 7.2, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      // Sleek forward-swept hair/helmet crest
      ctx.fillStyle = colors.secondary;
      ctx.beginPath();
      ctx.arc(headX - 0.5, headY - 1.5, 6.8, Math.PI * 1.02, Math.PI * 1.92);
      ctx.fill();
      // Glowing forward-facing cyber visor
      ctx.fillStyle = colors.visor;
      ctx.fillRect(headX + 1, headY - 2, 6.6, 3.8);
    }

    // Post-campaign endless loop role indicator above the runner
    if (game.state === 'PLAYING' && (game.isPunishmentLoop() || game.isLiberatedLoop())) {
      ctx.save();
      ctx.shadowBlur = 0;
      ctx.font = `800 9px 'JetBrains Mono', ui-monospace, monospace`;
      ctx.textAlign = 'center';
      ctx.fillStyle = game.isLiberatedLoop() ? '#7df9ff' : '#ff4d79';
      ctx.fillText(game.isLiberatedLoop() ? 'ROOT [已自由]' : 'ARCHITECT [受罚]', 0, -h - 14);
      ctx.restore();
    }

    // Active timed Neon Shield aura around the runner (arc reflects remaining duration; blinks near expiry)
    if (game.shieldActive) {
      const maxDur = Math.max(1, game.getSkinPerks().shieldDuration);
      const ratio = Math.max(0, Math.min(1, game.shieldTimer / maxDur));
      const isExpiring = game.shieldTimer <= PHYSICS.SHIELD_WARN_TIME;
      const blinkOn = !isExpiring || Math.floor(game.elapsedTime * 14) % 2 === 0;
      if (blinkOn) {
        const shieldRadius = Math.max(hw, h * 0.56) + 8;
        const centerY = -h / 2;
        const pulse = 1 + Math.sin(game.elapsedTime * 8) * 0.05;
        const ringColor = isExpiring ? theme.orb : theme.primary;
        ctx.save();
        ctx.translate(0, centerY);
        ctx.scale(pulse, pulse);

        // Faint full ring track
        ctx.strokeStyle = `${ringColor}44`;
        ctx.lineWidth = 1.6;
        ctx.beginPath();
        ctx.arc(0, 0, shieldRadius, 0, Math.PI * 2);
        ctx.stroke();

        // Remaining time arc
        ctx.strokeStyle = ringColor;
        ctx.shadowColor = ringColor;
        ctx.shadowBlur = 14;
        ctx.lineWidth = 2.6;
        ctx.beginPath();
        ctx.arc(0, 0, shieldRadius, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * ratio);
        ctx.stroke();

        ctx.rotate(game.elapsedTime * 2.4);
        ctx.setLineDash([12, 10]);
        ctx.strokeStyle = '#ffffffbb';
        ctx.lineWidth = 1.4;
        ctx.beginPath();
        ctx.arc(0, 0, shieldRadius - 4, 0, Math.PI * 2);
        ctx.stroke();
        ctx.restore();
      }
    }

    ctx.restore();
  }

  private drawTutorialHints(ctx: CanvasRenderingContext2D, game: NeonRunnerGame, theme: ThemePalette): void {
    const px = game.player.x;
    let label: string | null = null;
    let hx = 0;
    let hy = 0;

    // Prioritize the nearest upcoming hazard within reaction range
    for (const h of game.hazards) {
      if (h.x + h.w < px + 10 || h.x > px + 360) continue;
      label = isOverheadHazard(h.kind) ? '↓ 滑铲' : '↑ 跳跃';
      hx = h.x + h.w / 2;
      hy = h.y - 22;
      break;
    }

    // Or if standing on a floating rail, hint drop-through
    if (!label && game.player.grounded && game.player.standingOneWay) {
      label = '↓ 穿层';
      hx = px + WORLD.PLAYER_STAND_W / 2;
      hy = game.player.y - WORLD.PLAYER_STAND_H - 22;
    }

    if (!label) return;
    const bob = Math.sin(game.elapsedTime * 8) * 3;
    ctx.save();
    ctx.font = `700 12px system-ui, -apple-system, 'PingFang SC', sans-serif`;
    const textW = ctx.measureText(label).width;
    const pillW = textW + 16;
    const pillH = 22;
    ctx.fillStyle = 'rgba(6, 12, 28, 0.82)';
    ctx.strokeStyle = theme.primary;
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.roundRect(hx - pillW / 2, hy + bob - pillH / 2, pillW, pillH, 999);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = theme.primary;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(label, hx, hy + bob + 0.5);
    ctx.restore();
  }

  private drawFloatingTexts(ctx: CanvasRenderingContext2D, game: NeonRunnerGame): void {
    for (const ft of game.floatingTexts) {
      const progress = Math.max(0, ft.life / ft.maxLife);
      ctx.save();
      ctx.globalAlpha = Math.min(1, progress * 1.4);
      ctx.font = `800 ${Math.round(14 * ft.scale)}px 'JetBrains Mono', ui-monospace, monospace`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = 'rgba(4, 8, 20, 0.72)';
      ctx.fillText(ft.text, ft.x + 1, ft.y + 1.5);
      ctx.fillStyle = ft.color;
      ctx.fillText(ft.text, ft.x, ft.y);
      ctx.restore();
    }
  }

  private drawParticles(ctx: CanvasRenderingContext2D, game: NeonRunnerGame): void {
    for (const pt of game.particles) {
      ctx.save();
      ctx.globalAlpha = pt.alpha;
      if (pt.shape === 'ring') {
        ctx.strokeStyle = pt.color;
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.arc(pt.x, pt.y, pt.size, 0, Math.PI * 2);
        ctx.stroke();
      } else {
        ctx.translate(pt.x, pt.y);
        ctx.rotate(pt.rotation);
        ctx.fillStyle = pt.color;
        if (pt.shape === 'shard') {
          ctx.beginPath();
          ctx.moveTo(0, -pt.size);
          ctx.lineTo(pt.size * 0.7, pt.size * 0.8);
          ctx.lineTo(-pt.size * 0.7, pt.size * 0.5);
          ctx.closePath();
          ctx.fill();
        } else {
          ctx.fillRect(-pt.size / 2, -pt.size / 2, pt.size, pt.size);
        }
      }
      ctx.restore();
    }
  }
}
