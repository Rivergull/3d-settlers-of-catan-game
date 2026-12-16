import { actionForCode, settings, type ActionId } from './settings';

const HELD_ACTIONS: ActionId[] = ['panUp', 'panDown', 'panLeft', 'panRight', 'rotateLeft', 'rotateRight'];

/** Central keyboard router driven by the user's (rebindable) bindings. */
export class Input {
  private held = new Set<string>();
  /** Shift modifier: turns Pan Up / Pan Down into zoom in / out. */
  private shift = false;
  /** True while the keybinding editor is waiting for a key. */
  listening = false;
  handlers: Partial<Record<ActionId, () => void>> = {};

  constructor() {
    window.addEventListener('keydown', (e) => this.onDown(e));
    window.addEventListener('keyup', (e) => { this.held.delete(e.code); if (!e.shiftKey) this.shift = false; });
    window.addEventListener('blur', () => { this.held.clear(); this.shift = false; });
  }

  /** Keyboard camera control is suspended while typing, rebinding, or inside a modal. */
  paused(): boolean {
    if (this.listening) return true;
    const a = document.activeElement as HTMLElement | null;
    if (a && (a.tagName === 'INPUT' || a.tagName === 'TEXTAREA' || a.tagName === 'SELECT' || a.isContentEditable)) return true;
    return !!document.querySelector('.backdrop, .start, .tut-layer');
  }

  private onDown(e: KeyboardEvent) {
    if (this.listening) return;
    this.shift = e.shiftKey;
    const action = actionForCode(e.code);
    if (this.paused()) {
      this.held.clear();
      this.shift = false;
      if (e.code === 'Escape' && !this.listening) {
        const close = document.querySelector('.backdrop [data-dismiss]') as HTMLElement | null;
        close?.click();
      }
      return;
    }
    if (!action) return;
    if (HELD_ACTIONS.includes(action)) {
      this.held.add(e.code);
      e.preventDefault();
      return;
    }
    if (e.repeat) return;
    e.preventDefault();
    this.handlers[action]?.();
  }

  private isHeld(id: ActionId): boolean {
    const [a, b] = settings.get().bindings[id];
    return (!!a && this.held.has(a)) || (!!b && this.held.has(b));
  }

  private readonly ax = { x: 0, z: 0, rot: 0, zoom: 0 };

  /**
   * x: strafe (+right), z: forward (+forward), rot: (+left), zoom: (+in).
   * With Shift held, Pan Up / Pan Down zoom instead of panning forward/back.
   * Returns a reused object (no per-frame allocation).
   */
  axis() {
    const ax = this.ax;
    if (this.paused()) { this.held.clear(); this.shift = false; ax.x = ax.z = ax.rot = ax.zoom = 0; return ax; }
    const fb = (this.isHeld('panUp') ? 1 : 0) - (this.isHeld('panDown') ? 1 : 0);
    ax.x = (this.isHeld('panRight') ? 1 : 0) - (this.isHeld('panLeft') ? 1 : 0);
    ax.z = this.shift ? 0 : fb;
    ax.zoom = this.shift ? fb : 0;
    ax.rot = (this.isHeld('rotateLeft') ? 1 : 0) - (this.isHeld('rotateRight') ? 1 : 0);
    return ax;
  }
}
