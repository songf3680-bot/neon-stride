import type { InputSource } from './types.ts';

export interface InputCallbacks {
  onJumpPress: (source: InputSource) => void;
  onJumpRelease: () => void;
  onDownPress: (source: InputSource) => void;
  onDownRelease: () => void;
  onPauseToggle: () => void;
  onQuickConfirm: () => void;
}

const SWIPE_THRESHOLD_PX = 22;
const TAP_MAX_MOVE_PX = 14;

export class InputController {
  private readonly target: HTMLElement;
  private readonly callbacks: InputCallbacks;
  private jumpKeyDown = false;
  private downKeyDown = false;

  private touchActive = false;
  private touchId: number | null = null;
  private touchDownHeld = false;
  private anchorX = 0;
  private anchorY = 0;
  private startX = 0;
  private startY = 0;
  private swipedInGesture = false;

  constructor(target: HTMLElement, callbacks: InputCallbacks) {
    this.target = target;
    this.callbacks = callbacks;
    this.bind();
  }

  private bind(): void {
    window.addEventListener('keydown', this.handleKeyDown);
    window.addEventListener('keyup', this.handleKeyUp);
    window.addEventListener('blur', this.handleBlur);

    this.target.addEventListener('touchstart', this.handleTouchStart, { passive: false });
    this.target.addEventListener('touchmove', this.handleTouchMove, { passive: false });
    this.target.addEventListener('touchend', this.handleTouchEnd, { passive: false });
    this.target.addEventListener('touchcancel', this.handleTouchCancel, { passive: false });
  }

  public destroy(): void {
    window.removeEventListener('keydown', this.handleKeyDown);
    window.removeEventListener('keyup', this.handleKeyUp);
    window.removeEventListener('blur', this.handleBlur);

    this.target.removeEventListener('touchstart', this.handleTouchStart);
    this.target.removeEventListener('touchmove', this.handleTouchMove);
    this.target.removeEventListener('touchend', this.handleTouchEnd);
    this.target.removeEventListener('touchcancel', this.handleTouchCancel);
  }

  private isInteractiveElement(el: EventTarget | null): boolean {
    if (!(el instanceof HTMLElement)) return false;
    return Boolean(el.closest('button, a, input, select, textarea'));
  }

  private handleKeyDown = (e: KeyboardEvent): void => {
    const code = e.code;
    if (code === 'Space' || code === 'ArrowUp' || code === 'KeyW') {
      // Avoid hijacking Space when user explicitly focuses a button other than quick-start.
      if (code === 'Space' && this.isInteractiveElement(e.target)) return;
      e.preventDefault();
      if (!this.jumpKeyDown) {
        this.jumpKeyDown = true;
        this.callbacks.onJumpPress('keyboard');
      }
      return;
    }

    if (code === 'ArrowDown' || code === 'KeyS') {
      e.preventDefault();
      if (!this.downKeyDown) {
        this.downKeyDown = true;
        this.callbacks.onDownPress('keyboard');
      }
      return;
    }

    if (code === 'Escape' || code === 'KeyP') {
      e.preventDefault();
      this.callbacks.onPauseToggle();
      return;
    }

    if (code === 'Enter' && !this.isInteractiveElement(e.target)) {
      e.preventDefault();
      this.callbacks.onQuickConfirm();
    }
  };

  private handleKeyUp = (e: KeyboardEvent): void => {
    const code = e.code;
    if (code === 'Space' || code === 'ArrowUp' || code === 'KeyW') {
      this.jumpKeyDown = false;
      this.callbacks.onJumpRelease();
    } else if (code === 'ArrowDown' || code === 'KeyS') {
      this.downKeyDown = false;
      this.callbacks.onDownRelease();
    }
  };

  private handleBlur = (): void => {
    if (this.jumpKeyDown) {
      this.jumpKeyDown = false;
      this.callbacks.onJumpRelease();
    }
    if (this.downKeyDown || this.touchDownHeld) {
      this.downKeyDown = false;
      this.touchDownHeld = false;
      this.callbacks.onDownRelease();
    }
    this.touchActive = false;
    this.touchId = null;
  };

  private handleTouchStart = (e: TouchEvent): void => {
    if (this.isInteractiveElement(e.target)) return;
    if (e.changedTouches.length === 0) return;
    e.preventDefault();

    const t = e.changedTouches[0];
    this.touchActive = true;
    this.touchId = t.identifier;
    this.anchorX = t.clientX;
    this.anchorY = t.clientY;
    this.startX = t.clientX;
    this.startY = t.clientY;
    this.swipedInGesture = false;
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
      if (dy < 0) {
        if (this.touchDownHeld) {
          this.touchDownHeld = false;
          this.callbacks.onDownRelease();
        }
        this.callbacks.onJumpPress('touch');
      } else {
        this.touchDownHeld = true;
        this.callbacks.onDownPress('touch');
      }
      // Reset anchor so a continuous up->down or down->up flick registers without lifting.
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
      this.callbacks.onDownRelease();
    }

    if (!this.swipedInGesture) {
      const totalMove = Math.hypot(touch.clientX - this.startX, touch.clientY - this.startY);
      if (totalMove <= TAP_MAX_MOVE_PX) {
        this.callbacks.onQuickConfirm();
      }
    }

    this.touchActive = false;
    this.touchId = null;
  };

  private handleTouchCancel = (): void => {
    if (this.touchDownHeld) {
      this.touchDownHeld = false;
      this.callbacks.onDownRelease();
    }
    this.touchActive = false;
    this.touchId = null;
  };
}
