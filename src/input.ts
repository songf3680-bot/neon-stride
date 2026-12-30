import type { InputReleaseReason, InputSource } from './types.ts';

export interface HeldInputState {
  jumpHeld: boolean;
  downHeld: boolean;
}

export interface InputCallbacks {
  onJumpPress: (source: InputSource) => void;
  onJumpRelease: (reason: InputReleaseReason) => void;
  onDownPress: (source: InputSource) => void;
  onDownRelease: (reason: InputReleaseReason) => void;
  onPauseToggle: () => void;
  onQuickConfirm: () => void;
  onDimensionSwitch?: () => void;
  onGravityFlip?: () => void;
  onHorizontalSwipe?: (dir: 'left' | 'right') => void;
  onSystemInterrupt?: () => void;
}

const SWIPE_THRESHOLD_PX = 22;
const HORIZ_SWIPE_THRESHOLD_PX = 28;
const TAP_MAX_MOVE_PX = 14;
const JUMP_KEYS = new Set(['Space', 'ArrowUp', 'KeyW']);
const DOWN_KEYS = new Set(['ArrowDown', 'KeyS']);

export class InputController {
  private readonly target: HTMLElement;
  private readonly callbacks: InputCallbacks;
  private readonly pressedJumpKeys = new Set<string>();
  private readonly pressedDownKeys = new Set<string>();

  private touchActive = false;
  private touchId: number | null = null;
  private touchDownHeld = false;
  private anchorX = 0;
  private anchorY = 0;
  private startX = 0;
  private startY = 0;
  private swipedInGesture = false;
  private lastHorizontalSwipeDir: 'left' | 'right' | null = null;

  constructor(target: HTMLElement, callbacks: InputCallbacks) {
    this.target = target;
    this.callbacks = callbacks;
    this.bind();
  }

  public getHeldState(): HeldInputState {
    return {
      jumpHeld: this.pressedJumpKeys.size > 0,
      downHeld: this.pressedDownKeys.size > 0 || this.touchDownHeld,
    };
  }

  private bind(): void {
    window.addEventListener('keydown', this.handleKeyDown);
    window.addEventListener('keyup', this.handleKeyUp);
    window.addEventListener('blur', this.handleBlur);
    document.addEventListener('visibilitychange', this.handleVisibilityChange);

    this.target.addEventListener('touchstart', this.handleTouchStart, { passive: false });
    this.target.addEventListener('touchmove', this.handleTouchMove, { passive: false });
    this.target.addEventListener('touchend', this.handleTouchEnd, { passive: false });
    this.target.addEventListener('touchcancel', this.handleTouchCancel, { passive: false });
  }

  public destroy(): void {
    window.removeEventListener('keydown', this.handleKeyDown);
    window.removeEventListener('keyup', this.handleKeyUp);
    window.removeEventListener('blur', this.handleBlur);
    document.removeEventListener('visibilitychange', this.handleVisibilityChange);

    this.target.removeEventListener('touchstart', this.handleTouchStart);
    this.target.removeEventListener('touchmove', this.handleTouchMove);
    this.target.removeEventListener('touchend', this.handleTouchEnd);
    this.target.removeEventListener('touchcancel', this.handleTouchCancel);
  }

  private isInteractiveElement(el: EventTarget | null): boolean {
    if (typeof HTMLElement === 'undefined' || !(el instanceof HTMLElement)) return false;
    return Boolean(el.closest('button, a, input, select, textarea'));
  }

  /** Allow native touch scrolling inside visible scrollable menu overlays on short landscape viewports. */
  private isScrollableOverlayTarget(el: EventTarget | null): boolean {
    if (typeof HTMLElement === 'undefined' || !(el instanceof HTMLElement)) return false;
    const overlay = el.closest('.overlay');
    if (!overlay || overlay.classList.contains('hidden')) return false;
    return overlay.scrollHeight > overlay.clientHeight + 2;
  }

  private getVisibleScrollableOverlay(): HTMLElement | null {
    if (typeof document === 'undefined' || typeof document.querySelectorAll !== 'function') return null;
    const overlays = document.querySelectorAll<HTMLElement>('.overlay:not(.hidden)');
    for (const overlay of overlays) {
      if (overlay.scrollHeight > overlay.clientHeight + 2) {
        return overlay;
      }
    }
    return null;
  }

  public releaseAllInputs(reason: InputReleaseReason = 'system'): void {
    if (this.pressedJumpKeys.size > 0) {
      this.pressedJumpKeys.clear();
      this.callbacks.onJumpRelease(reason);
    }
    if (this.pressedDownKeys.size > 0 || this.touchDownHeld) {
      this.pressedDownKeys.clear();
      this.touchDownHeld = false;
      this.callbacks.onDownRelease(reason);
    }
    this.touchActive = false;
    this.touchId = null;
    this.swipedInGesture = false;
    this.lastHorizontalSwipeDir = null;
  }

  private handleKeyDown = (e: KeyboardEvent): void => {
    const code = e.code;

    if (JUMP_KEYS.has(code)) {
      // Preserve keyboard accessibility when a button/control explicitly holds focus.
      if (code === 'Space' && this.isInteractiveElement(e.target)) return;
      if (code === 'ArrowUp') {
        if (this.isScrollableOverlayTarget(e.target)) return;
        const overlay = this.getVisibleScrollableOverlay();
        if (overlay) {
          e.preventDefault();
          overlay.scrollBy({ top: -48 });
          return;
        }
      }
      e.preventDefault();
      if (e.repeat) return;
      const wasEmpty = this.pressedJumpKeys.size === 0;
      this.pressedJumpKeys.add(code);
      if (wasEmpty) {
        this.callbacks.onJumpPress('keyboard');
      }
      return;
    }

    if (DOWN_KEYS.has(code)) {
      if (code === 'ArrowDown') {
        if (this.isScrollableOverlayTarget(e.target)) return;
        const overlay = this.getVisibleScrollableOverlay();
        if (overlay) {
          e.preventDefault();
          overlay.scrollBy({ top: 48 });
          return;
        }
      }
      e.preventDefault();
      if (e.repeat) return;
      const wasEmpty = this.pressedDownKeys.size === 0;
      this.pressedDownKeys.add(code);
      if (wasEmpty) {
        this.callbacks.onDownPress('keyboard');
      }
      return;
    }

    if (code === 'KeyQ' && !this.isInteractiveElement(e.target)) {
      e.preventDefault();
      if (e.repeat) return;
      this.callbacks.onDimensionSwitch?.();
      return;
    }

    if (code === 'KeyE' && !this.isInteractiveElement(e.target)) {
      e.preventDefault();
      if (e.repeat) return;
      this.callbacks.onGravityFlip?.();
      return;
    }

    if (code === 'Escape' || code === 'KeyP') {
      e.preventDefault();
      if (e.repeat) return;
      this.callbacks.onPauseToggle();
      return;
    }

    if (code === 'Enter' && !this.isInteractiveElement(e.target)) {
      e.preventDefault();
      if (e.repeat) return;
      this.callbacks.onQuickConfirm();
    }
  };

  private handleKeyUp = (e: KeyboardEvent): void => {
    const code = e.code;
    if (JUMP_KEYS.has(code)) {
      if (this.pressedJumpKeys.delete(code) && this.pressedJumpKeys.size === 0) {
        this.callbacks.onJumpRelease('user');
      }
    } else if (DOWN_KEYS.has(code)) {
      if (this.pressedDownKeys.delete(code) && this.pressedDownKeys.size === 0 && !this.touchDownHeld) {
        this.callbacks.onDownRelease('user');
      }
    }
  };

  private handleBlur = (): void => {
    this.releaseAllInputs('system');
    this.callbacks.onSystemInterrupt?.();
  };

  private handleVisibilityChange = (): void => {
    if (document.hidden) {
      this.releaseAllInputs('system');
      this.callbacks.onSystemInterrupt?.();
    }
  };

  private handleTouchStart = (e: TouchEvent): void => {
    if (this.isInteractiveElement(e.target)) return;
    if (this.isScrollableOverlayTarget(e.target)) return;
    if (e.changedTouches.length === 0) return;
    e.preventDefault();

    // Ignore secondary fingers while a primary touch gesture is already active.
    if (this.touchActive && this.touchId !== null) return;

    const t = e.changedTouches[0];
    this.touchActive = true;
    this.touchId = t.identifier;
    this.anchorX = t.clientX;
    this.anchorY = t.clientY;
    this.startX = t.clientX;
    this.startY = t.clientY;
    this.swipedInGesture = false;
    this.lastHorizontalSwipeDir = null;
  };

  private handleTouchMove = (e: TouchEvent): void => {
    if (!this.touchActive || this.touchId === null) return;
    if (this.isInteractiveElement(e.target)) return;
    e.preventDefault();

    const touch = Array.from(e.changedTouches).find((item) => item.identifier === this.touchId);
    if (!touch) return;

    const dx = touch.clientX - this.anchorX;
    const dy = touch.clientY - this.anchorY;

    if (Math.abs(dy) >= SWIPE_THRESHOLD_PX && Math.abs(dy) >= Math.abs(dx) * 0.75) {
      this.swipedInGesture = true;
      this.lastHorizontalSwipeDir = null;
      if (dy < 0) {
        if (this.touchDownHeld) {
          this.touchDownHeld = false;
          if (this.pressedDownKeys.size === 0) {
            this.callbacks.onDownRelease('user');
          }
        }
        this.callbacks.onJumpPress('touch');
      } else {
        this.touchDownHeld = true;
        this.callbacks.onDownPress('touch');
      }
      // Reset anchor so a continuous up->down or down->up flick registers without lifting.
      this.anchorX = touch.clientX;
      this.anchorY = touch.clientY;
    } else if (Math.abs(dx) >= HORIZ_SWIPE_THRESHOLD_PX && Math.abs(dx) > Math.abs(dy) * 1.35) {
      const dir: 'left' | 'right' = dx > 0 ? 'right' : 'left';
      this.swipedInGesture = true;
      if (this.lastHorizontalSwipeDir !== dir) {
        this.lastHorizontalSwipeDir = dir;
        this.callbacks.onHorizontalSwipe?.(dir);
      }
      this.anchorX = touch.clientX;
      this.anchorY = touch.clientY;
    }
  };

  private handleTouchEnd = (e: TouchEvent): void => {
    if (!this.touchActive || this.touchId === null) return;
    const touch = Array.from(e.changedTouches).find((item) => item.identifier === this.touchId);
    if (!touch) return;

    if (this.touchDownHeld) {
      this.touchDownHeld = false;
      if (this.pressedDownKeys.size === 0) {
        this.callbacks.onDownRelease('user');
      }
    }

    if (!this.swipedInGesture) {
      const totalMove = Math.hypot(touch.clientX - this.startX, touch.clientY - this.startY);
      if (totalMove <= TAP_MAX_MOVE_PX) {
        this.callbacks.onQuickConfirm();
      }
    }

    this.touchActive = false;
    this.touchId = null;
    this.swipedInGesture = false;
    this.lastHorizontalSwipeDir = null;
  };

  private handleTouchCancel = (e: TouchEvent): void => {
    if (!this.touchActive || this.touchId === null) return;
    const matched = Array.from(e.changedTouches).some((item) => item.identifier === this.touchId);
    if (!matched) return;

    if (this.touchDownHeld) {
      this.touchDownHeld = false;
      if (this.pressedDownKeys.size === 0) {
        this.callbacks.onDownRelease('system');
      }
    }
    this.touchActive = false;
    this.touchId = null;
    this.swipedInGesture = false;
    this.lastHorizontalSwipeDir = null;
  };
}
