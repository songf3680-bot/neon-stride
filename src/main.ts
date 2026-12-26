import './style.css';
import { NeonRunnerGame } from './game.ts';
import { InputController } from './input.ts';
import { NeonRenderer } from './renderer.ts';
import { SKINS } from './skins.ts';
import { PHYSICS, type GameState, type RunSummary, type SaveData, type SkinId } from './types.ts';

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
const screenShop = byId<HTMLElement>('screen-shop');
const screenPause = byId<HTMLElement>('screen-pause');
const screenGameOver = byId<HTMLElement>('screen-gameover');

const titleBest = byId<HTMLElement>('title-best');
const titleTotalEnergy = byId<HTMLElement>('title-total-energy');
const btnStart = byId<HTMLButtonElement>('btn-start');
const btnShop = byId<HTMLButtonElement>('btn-shop');
const shopBadge = byId<HTMLSpanElement>('shop-badge');
const btnTitleMute = byId<HTMLButtonElement>('btn-title-mute');

const shopEnergy = byId<HTMLElement>('shop-energy');
const shopGrid = byId<HTMLDivElement>('shop-grid');
const shopFeedback = byId<HTMLParagraphElement>('shop-feedback');
const btnShopBack = byId<HTMLButtonElement>('btn-shop-back');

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
const goSkinHint = byId<HTMLParagraphElement>('gameover-skin-hint');
const btnRestart = byId<HTMLButtonElement>('btn-restart');
const btnGameOverMenu = byId<HTMLButtonElement>('btn-gameover-menu');

let shopOpen = false;
let shopFeedbackTimer: number | null = null;

function clearShopFeedback(): void {
  if (shopFeedbackTimer !== null) {
    window.clearTimeout(shopFeedbackTimer);
    shopFeedbackTimer = null;
  }
  shopFeedback.textContent = '';
  shopFeedback.classList.remove('warn');
}

function setShopFeedback(message: string, warn = false): void {
  shopFeedback.textContent = message;
  shopFeedback.classList.toggle('warn', warn);
  if (shopFeedbackTimer !== null) {
    window.clearTimeout(shopFeedbackTimer);
  }
  shopFeedbackTimer = window.setTimeout(() => {
    clearShopFeedback();
  }, 2200);
}

function renderShopGrid(save: SaveData): void {
  const activeEl = document.activeElement;
  const focusedSkinId =
    activeEl instanceof HTMLElement && shopGrid.contains(activeEl)
      ? (activeEl.closest<HTMLElement>('.skin-card')?.dataset.skinId ?? null)
      : null;

  shopEnergy.textContent = String(save.totalEnergy);
  shopGrid.textContent = '';

  let focusTarget: HTMLButtonElement | null = null;

  for (const skin of SKINS) {
    const unlocked = save.unlockedSkins.includes(skin.id);
    const equipped = save.equippedSkin === skin.id;
    const affordable = !unlocked && save.totalEnergy >= skin.cost;

    const card = document.createElement('button');
    card.type = 'button';
    card.className = 'skin-card';
    card.dataset.skinId = skin.id;
    if (equipped) card.classList.add('equipped');
    if (!unlocked) card.classList.add('locked');
    if (affordable) card.classList.add('affordable');

    const head = document.createElement('div');
    head.className = 'skin-card-head';

    const swatch = document.createElement('span');
    swatch.className = 'skin-swatch';
    swatch.style.setProperty('--swatch-primary', skin.primary ?? '#00f0ff');
    swatch.style.setProperty('--swatch-secondary', skin.secondary ?? '#3b82f6');
    swatch.style.setProperty('--swatch-fill', skin.bodyFill);

    const meta = document.createElement('div');
    meta.className = 'skin-meta';

    const name = document.createElement('span');
    name.className = 'skin-name';
    name.textContent = skin.name;

    const code = document.createElement('span');
    code.className = 'skin-code';
    code.textContent = `${skin.rarity} · ${skin.code}`;

    meta.append(name, code);
    head.append(swatch, meta);

    const skill = document.createElement('div');
    skill.className = 'skin-skill';
    skill.textContent = `★ ${skin.skillTitle}：${skin.skillDesc}`;

    const tag = document.createElement('span');
    tag.className = 'skin-tag';
    tag.textContent = skin.tag;

    const status = document.createElement('span');
    status.className = 'skin-status';
    if (equipped) {
      status.textContent = '已装备';
    } else if (unlocked) {
      status.textContent = '点击装备';
    } else {
      status.textContent = `⚡ ${skin.cost} 解锁`;
    }

    card.append(head, skill, tag, status);
    card.addEventListener('click', () => handleSkinSelect(skin.id));
    shopGrid.append(card);

    if (focusedSkinId && skin.id === focusedSkinId) {
      focusTarget = card;
    }
  }

  if (focusTarget) {
    focusTarget.focus({ preventScroll: true });
  }
}

function updateGameOverSkinHint(summary?: RunSummary): void {
  const parts: string[] = [];
  if (summary && !summary.isNewBest && summary.bestScore > summary.score) {
    const gap = summary.bestScore - summary.score;
    if (gap <= 300) {
      parts.push(`距最高分仅差 ${gap} 分`);
    }
  }
  const next = game.getNextUnlockableSkin();
  if (next) {
    const diff = next.cost - game.save.totalEnergy;
    if (diff <= 0) {
      parts.push(`⚡ 能量已足够解锁「${next.name}」`);
    } else {
      parts.push(`再攒 ${diff} 能量可解锁「${next.name}」`);
    }
  }
  if (parts.length === 0) {
    goSkinHint.classList.add('hidden');
    return;
  }
  goSkinHint.classList.remove('hidden');
  goSkinHint.textContent = parts.join(' · ');
}

function openShop(): void {
  if (game.state !== 'TITLE') return;
  game.audio.unlock();
  game.audio.playUiClick();
  clearShopFeedback();
  shopOpen = true;
  screenTitle.classList.add('hidden');
  screenShop.classList.remove('hidden');
  screenShop.scrollTop = 0;
  renderShopGrid(game.save);
}

function closeShop(): void {
  if (!shopOpen) return;
  game.audio.playUiClick();
  clearShopFeedback();
  shopOpen = false;
  screenShop.classList.add('hidden');
  if (game.state === 'TITLE') {
    screenTitle.classList.remove('hidden');
    screenTitle.scrollTop = 0;
  }
}

function handleSkinSelect(skinId: SkinId): void {
  const wasEquipped = game.save.equippedSkin === skinId;
  const res = game.selectOrBuySkin(skinId);
  if (res.status === 'unlocked' && res.skin) {
    setShopFeedback(`已解锁并装备「${res.skin.name}」`);
  } else if (res.status === 'equipped' && res.skin) {
    setShopFeedback(wasEquipped ? `当前已装备「${res.skin.name}」` : `已切换为「${res.skin.name}」`);
  } else if (res.status === 'insufficient' && res.skin) {
    const need = res.skin.cost - game.save.totalEnergy;
    setShopFeedback(`能量不足，还差 ${need} 能量解锁「${res.skin.name}」`, true);
  }
}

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
  shopBadge.classList.toggle('hidden', !game.hasAffordableSkin());
  if (shopOpen) {
    renderShopGrid(save);
  }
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
  if (state !== 'TITLE') {
    shopOpen = false;
    clearShopFeedback();
  }
  screenShop.classList.toggle('hidden', !shopOpen || state !== 'TITLE');
  screenTitle.classList.toggle('hidden', state !== 'TITLE' || shopOpen);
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
    updateGameOverSkinHint(summary);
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
    shieldChargeCost,
    shieldActive,
    shieldTimer,
    shieldDuration,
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
      const timePct = Math.max(0, Math.min(100, (shieldTimer / Math.max(1, shieldDuration)) * 100));
      hudShieldFill.style.width = `${timePct}%`;
      hudShieldLabel.textContent = `SHIELD ${shieldTimer.toFixed(1)}s`;
    } else {
      const chargePct = Math.min(100, (shieldCharge / Math.max(1, shieldChargeCost)) * 100);
      hudShieldFill.style.width = `${chargePct}%`;
      hudShieldLabel.textContent = `SHIELD ${shieldCharge}/${shieldChargeCost}`;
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
  onJumpPress: (source) => {
    if (shopOpen) return;
    game.onJumpPress(source);
  },
  onJumpRelease: (reason) => game.onJumpRelease(reason),
  onDownPress: (source) => {
    if (shopOpen) return;
    game.onDownPress(source);
  },
  onDownRelease: (reason) => game.onDownRelease(reason),
  onPauseToggle: () => {
    if (shopOpen) {
      closeShop();
      return;
    }
    game.togglePause();
  },
  onQuickConfirm: () => {
    if (shopOpen) return;
    game.onQuickConfirm();
  },
  onSystemInterrupt: () => {
    if (game.state === 'PLAYING') {
      game.pause();
    }
  },
});
game.setHeldStateProvider(() => input.getHeldState());

// Menu & HUD buttons
btnStart.addEventListener('click', () => game.startRun());
btnShop.addEventListener('click', () => openShop());
btnShopBack.addEventListener('click', () => closeShop());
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
