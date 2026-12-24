import './style.css';
import { NeonRunnerGame } from './game.ts';
import { InputController } from './input.ts';
import { NeonRenderer } from './renderer.ts';
import { PHYSICS, type GameState, type RunSummary, type SaveData } from './types.ts';

function byId<T extends HTMLElement>(id: string): T {
  const el = document.getElementById(id);
  if (!el) throw new Error(`Missing required element #${id}`);
  return el as T;
}

const appRoot = byId<HTMLDivElement>('app');
const canvas = byId<HTMLCanvasElement>('game-canvas');
const hud = byId<HTMLElement>('hud');
const hudScore = byId<HTMLSpanElement>('hud-score');
const hudTier = byId<HTMLSpanElement>('hud-tier');
const hudEnergy = byId<HTMLSpanElement>('hud-energy');
const hudBest = byId<HTMLSpanElement>('hud-best');
const hudShieldBox = byId<HTMLDivElement>('hud-shield-box');
const hudShieldLabel = byId<HTMLSpanElement>('hud-shield-label');
const hudShieldFill = byId<HTMLDivElement>('hud-shield-fill');
const hudCombo = byId<HTMLSpanElement>('hud-combo');
const milestoneToast = byId<HTMLDivElement>('milestone-toast');

const screenTitle = byId<HTMLElement>('screen-title');
const screenPause = byId<HTMLElement>('screen-pause');
const screenGameOver = byId<HTMLElement>('screen-gameover');

const titleBest = byId<HTMLElement>('title-best');
const titleTotalEnergy = byId<HTMLElement>('title-total-energy');
const btnStart = byId<HTMLButtonElement>('btn-start');
const btnTitleMute = byId<HTMLButtonElement>('btn-title-mute');

const btnHudMute = byId<HTMLButtonElement>('btn-hud-mute');
const btnHudPause = byId<HTMLButtonElement>('btn-hud-pause');
const btnResume = byId<HTMLButtonElement>('btn-resume');
const btnPauseRestart = byId<HTMLButtonElement>('btn-pause-restart');
const btnPauseMenu = byId<HTMLButtonElement>('btn-pause-menu');

const goNewBest = byId<HTMLDivElement>('gameover-new-best');
const goScore = byId<HTMLElement>('go-score');
const goEnergy = byId<HTMLElement>('go-energy');
const goBest = byId<HTMLElement>('go-best');
const goTotalEnergy = byId<HTMLElement>('go-total-energy');
const btnRestart = byId<HTMLButtonElement>('btn-restart');
const btnGameOverMenu = byId<HTMLButtonElement>('btn-gameover-menu');

function formatScore(n: number): string {
  return String(Math.max(0, Math.floor(n))).padStart(5, '0');
}

function updateSaveUI(save: SaveData): void {
  titleBest.textContent = formatScore(save.bestScore);
  titleTotalEnergy.textContent = String(save.totalEnergy);
  hudBest.textContent = formatScore(save.bestScore);
  btnTitleMute.textContent = save.muted ? '音效：关' : '音效：开';
  btnHudMute.textContent = save.muted ? '🔇' : '🔊';
  btnHudMute.setAttribute('aria-pressed', String(save.muted));
}

let toastTimer: number | null = null;
function hideMilestoneToast(): void {
  if (toastTimer !== null) {
    window.clearTimeout(toastTimer);
    toastTimer = null;
  }
  milestoneToast.classList.add('hidden');
}

function showMilestoneToast(title: string, color: string): void {
  milestoneToast.textContent = title;
  milestoneToast.style.borderColor = color;
  milestoneToast.style.color = color;
  milestoneToast.style.boxShadow = `0 0 24px ${color}66`;
  milestoneToast.classList.remove('hidden');
  milestoneToast.style.animation = 'none';
  void milestoneToast.offsetWidth;
  milestoneToast.style.animation = '';

  if (toastTimer !== null) window.clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => {
    milestoneToast.classList.add('hidden');
    toastTimer = null;
  }, 1900);
}

function blurFocusedButton(): void {
  const active = document.activeElement;
  if (active instanceof HTMLButtonElement) {
    active.blur();
  }
}

let previousScreenState: GameState = 'TITLE';
function syncScreens(state: GameState, summary?: RunSummary): void {
  screenTitle.classList.toggle('hidden', state !== 'TITLE');
  screenPause.classList.toggle('hidden', state !== 'PAUSED');
  screenGameOver.classList.toggle('hidden', state !== 'GAME_OVER');
  hud.classList.toggle('hidden', state === 'TITLE');

  // Clear stale milestone banners when returning to menu, dying, or starting a fresh run.
  if (state === 'TITLE' || state === 'GAME_OVER' || (state === 'PLAYING' && previousScreenState !== 'PAUSED')) {
    hideMilestoneToast();
  }

  // When entering gameplay, release focus from menu/HUD buttons so Space immediately jumps.
  if (state === 'PLAYING') {
    blurFocusedButton();
  }

  // Reset overlay scroll position to top whenever a menu becomes visible.
  if (state === 'TITLE') screenTitle.scrollTop = 0;
  if (state === 'PAUSED') screenPause.scrollTop = 0;
  if (state === 'GAME_OVER') screenGameOver.scrollTop = 0;

  if (state === 'GAME_OVER' && summary) {
    goNewBest.classList.toggle('hidden', !summary.isNewBest);
    goScore.textContent = String(summary.score);
    goEnergy.textContent = `+${summary.energy}`;
    goBest.textContent = formatScore(summary.bestScore);
    goTotalEnergy.textContent = String(summary.totalEnergy);
  }

  previousScreenState = state;
}

const renderer = new NeonRenderer(canvas);
const game = new NeonRunnerGame({
  onStateChange: syncScreens,
  onHudUpdate: ({
    score,
    energy,
    bestScore,
    shieldCharge,
    shieldActive,
    shieldTimer,
    comboMultiplier,
    difficultyTag,
    difficultyColor,
  }) => {
    hudScore.textContent = formatScore(score);
    hudTier.textContent = difficultyTag;
    hudTier.style.color = difficultyColor;
    hudEnergy.textContent = String(energy);
    hudBest.textContent = formatScore(bestScore);

    const isExpiring = shieldActive && shieldTimer <= PHYSICS.SHIELD_WARN_TIME;
    hudShieldBox.classList.toggle('active', shieldActive);
    hudShieldBox.classList.toggle('expiring', isExpiring);

    if (shieldActive) {
      const timePct = Math.max(0, Math.min(100, (shieldTimer / PHYSICS.SHIELD_DURATION) * 100));
      hudShieldFill.style.width = `${timePct}%`;
      hudShieldLabel.textContent = `SHIELD ${shieldTimer.toFixed(1)}s`;
    } else {
      const chargePct = Math.min(100, (shieldCharge / PHYSICS.SHIELD_CHARGE_COST) * 100);
      hudShieldFill.style.width = `${chargePct}%`;
      hudShieldLabel.textContent = `SHIELD ${shieldCharge}/${PHYSICS.SHIELD_CHARGE_COST}`;
    }

    hudCombo.classList.toggle('hidden', comboMultiplier <= 1);
    if (comboMultiplier > 1) {
      hudCombo.textContent = `x${comboMultiplier}`;
    }
  },
  onMilestone: showMilestoneToast,
  onSaveChange: updateSaveUI,
});

updateSaveUI(game.save);
syncScreens(game.state);

function handleResize(): void {
  const viewW = renderer.resize();
  game.setVisibleWorldWidth(viewW);
}
handleResize();
window.addEventListener('resize', handleResize);
window.addEventListener('orientationchange', handleResize);
window.visualViewport?.addEventListener('resize', handleResize);

// Auto-pause and suspend audio cleanly when switching browser tabs.
document.addEventListener('visibilitychange', () => {
  game.audio.setTabHidden(document.hidden);
  if (document.hidden && game.state === 'PLAYING') {
    game.pause();
  }
  if (!document.hidden) {
    lastTime = performance.now();
  }
});

// Unlock menu ambient BGM on the very first user gesture (satisfies browser autoplay policy).
const unlockMenuAudio = (): void => {
  game.audio.unlock();
};
window.addEventListener('pointerdown', unlockMenuAudio, { once: true });
window.addEventListener('touchstart', unlockMenuAudio, { once: true, passive: true });
window.addEventListener('keydown', unlockMenuAudio, { once: true });

// Unified keyboard & mobile swipe controller
const input = new InputController(appRoot, {
  onJumpPress: (source) => game.onJumpPress(source),
  onJumpRelease: (reason) => game.onJumpRelease(reason),
  onDownPress: (source) => game.onDownPress(source),
  onDownRelease: (reason) => game.onDownRelease(reason),
  onPauseToggle: () => game.togglePause(),
  onQuickConfirm: () => game.onQuickConfirm(),
  onSystemInterrupt: () => {
    if (game.state === 'PLAYING') {
      game.pause();
    }
  },
});
game.setHeldStateProvider(() => input.getHeldState());

// Menu & HUD buttons
btnStart.addEventListener('click', () => game.startRun());
btnTitleMute.addEventListener('click', (e) => {
  game.toggleMute();
  // Blur only on pointer clicks (e.detail > 0) so keyboard Tab/Space accessibility stays intact.
  if (e.detail > 0) btnTitleMute.blur();
});
btnHudMute.addEventListener('click', (e) => {
  game.toggleMute();
  if (e.detail > 0) btnHudMute.blur();
});
btnHudPause.addEventListener('click', (e) => {
  game.togglePause();
  if (e.detail > 0) btnHudPause.blur();
});
btnResume.addEventListener('click', () => game.resume());
btnPauseRestart.addEventListener('click', () => game.startRun());
btnPauseMenu.addEventListener('click', () => game.goToTitle());
btnRestart.addEventListener('click', () => game.startRun());
btnGameOverMenu.addEventListener('click', () => game.goToTitle());

// Main animation loop
let lastTime = performance.now();
function frame(now: number): void {
  const dt = (now - lastTime) / 1000;
  lastTime = now;

  game.update(dt);
  renderer.render(game);
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
