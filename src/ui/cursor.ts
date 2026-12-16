/**
 * Zero-lag tabletop cursor: a brass-and-ivory stylus drawn as inline SVG.
 * Position is written straight to `transform` on every pointermove (no layout, no re-render).
 */
export type CursorBadge = 'road' | 'settlement' | 'city' | 'ship' | 'knight' | 'robber' | 'trade' | 'dev' | 'wall' | null;

const DEFS = `<defs>
  <linearGradient id="hhBrass" x1="0" y1="0" x2="1" y2="1">
    <stop offset="0" stop-color="#fff1c4"/><stop offset="0.35" stop-color="#e9bf62"/><stop offset="0.7" stop-color="#b07d2a"/><stop offset="1" stop-color="#6e4a16"/>
  </linearGradient>
  <linearGradient id="hhIvory" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fffaf0"/><stop offset="1" stop-color="#e7d8b8"/></linearGradient>
</defs>`;

const POINTER = `<svg class="cur-pointer" width="34" height="34" viewBox="0 0 34 34">${DEFS}
  <path d="M2 2 L2 26 L8.2 20.4 L12.6 30.4 L17.4 28.3 L13 18.6 L21.6 18.4 Z" fill="url(#hhBrass)" stroke="#3a2410" stroke-width="1.3" stroke-linejoin="round"/>
  <path d="M4.6 7.4 L4.6 20.8 L8.9 16.9 L15.4 16.8 Z" fill="url(#hhIvory)" opacity="0.92"/>
  <circle cx="2.4" cy="2.4" r="1.6" fill="#fff6d8" stroke="#3a2410" stroke-width="0.6"/>
  <circle cx="12.2" cy="22.6" r="1.25" fill="#6e4a16"/>
</svg>`;

const GRAB = `<svg class="cur-grab" width="36" height="36" viewBox="0 0 36 36">${DEFS}
  <circle cx="18" cy="18" r="13" fill="none" stroke="#3a2410" stroke-width="3"/>
  <circle cx="18" cy="18" r="13" fill="none" stroke="url(#hhBrass)" stroke-width="1.8"/>
  <path d="M18 2 L21 15 L34 18 L21 21 L18 34 L15 21 L2 18 L15 15 Z" fill="url(#hhBrass)" stroke="#3a2410" stroke-width="1.1" stroke-linejoin="round"/>
  <path d="M18 7 L19.6 16.4 L18 18 L16.4 16.4 Z" fill="#b8402e"/>
  <circle cx="18" cy="18" r="3.2" fill="url(#hhIvory)" stroke="#3a2410" stroke-width="0.8"/>
</svg>`;

const BADGES: Record<Exclude<CursorBadge, null>, string> = {
  road: '<path d="M3 11 L13 5" stroke="#3a2410" stroke-width="3.4" stroke-linecap="round"/><path d="M3 11 L13 5" stroke="#d9a35a" stroke-width="2" stroke-linecap="round"/>',
  settlement: '<path d="M3 9 L8 4 L13 9 L13 13 L3 13 Z" fill="#fff6e0" stroke="#3a2410" stroke-width="1.1" stroke-linejoin="round"/>',
  city: '<path d="M2 13 L2 7 L6 4 L9 7 L9 3 L10.5 3 L10.5 2 L12 2 L12 3 L14 3 L14 13 Z" fill="#fff6e0" stroke="#3a2410" stroke-width="1.1" stroke-linejoin="round"/>',
  ship: '<path d="M2 10 L14 10 L12 13 L4 13 Z" fill="#8a5a2b" stroke="#3a2410" stroke-width="0.9"/><path d="M8 2 L8 9 L3 9 Z" fill="#fff6e0" stroke="#3a2410" stroke-width="0.9"/><path d="M9 3 L13 9 L9 9 Z" fill="#f0e2c0" stroke="#3a2410" stroke-width="0.9"/>',
  knight: '<path d="M4 13 L4 7 Q8 1 12 7 L12 13 Z" fill="#cfd6df" stroke="#3a2410" stroke-width="1.1"/><path d="M5 8 L11 8" stroke="#3a2410" stroke-width="1.4"/><path d="M8 2 L8 0.5" stroke="#c8403a" stroke-width="2"/>',
  robber: '<path d="M3 14 Q3 6 8 3 Q13 6 13 14 Z" fill="#2a2630" stroke="#120f16" stroke-width="1"/><circle cx="6.6" cy="8.6" r="0.9" fill="#ff5a3c"/><circle cx="9.4" cy="8.6" r="0.9" fill="#ff5a3c"/>',
  trade: '<circle cx="8" cy="8" r="5.5" fill="#f2c45a" stroke="#3a2410" stroke-width="1.1"/><path d="M6 6 L10 6 M6 10 L10 10" stroke="#7a5418" stroke-width="1.2"/>',
  dev: '<rect x="4" y="2" width="8" height="12" rx="1.5" fill="#4b3a6e" stroke="#ffd98e" stroke-width="1.1"/><path d="M8 5 L9 7.4 L11.5 7.6 L9.6 9.2 L10.2 11.6 L8 10.3 L5.8 11.6 L6.4 9.2 L4.5 7.6 L7 7.4 Z" fill="#ffd98e"/>',
  wall: '<path d="M2 13 L2 6 L4 6 L4 8 L6 8 L6 6 L8 6 L8 8 L10 8 L10 6 L12 6 L12 8 L14 8 L14 13 Z" fill="#b9b2a4" stroke="#3a2410" stroke-width="1"/>',
};

export class TabletopCursor {
  readonly el: HTMLDivElement;
  private badgeEl: HTMLDivElement;
  private enabled = false;
  private x = -100;
  private y = -100;
  private overCanvas = false;
  private domHover = false;
  /** Supplied by the scene: is a legal 3D placement spot under the pointer? */
  ghostHover: () => boolean = () => false;
  /** Supplied by the scene: is the camera being keyboard-panned? */
  keyPanning: () => boolean = () => false;
  private dragging = false;
  private badge: CursorBadge = null;

  constructor() {
    this.el = document.createElement('div');
    this.el.className = 'hh-cursor hidden';
    this.el.innerHTML = `<div class="cur-ring"></div><div class="cur-body">${POINTER}${GRAB}</div><div class="cur-badge"></div>`;
    this.badgeEl = this.el.querySelector('.cur-badge')!;
    document.body.appendChild(this.el);

    window.addEventListener('pointermove', (e) => {
      if (e.pointerType === 'touch') { this.el.classList.add('hidden'); return; }
      this.x = e.clientX; this.y = e.clientY;
      this.el.style.transform = `translate3d(${this.x}px, ${this.y}px, 0)`;
      if (this.enabled) this.el.classList.remove('hidden');
      const t = e.target as HTMLElement;
      this.overCanvas = t.tagName === 'CANVAS';
      this.domHover = !!t.closest?.('button:not(:disabled), a, input, select, label, .res-pick:not(:disabled), [data-interactive]');
      this.refresh();
    }, { passive: true });
    window.addEventListener('pointerdown', (e) => {
      if (e.pointerType === 'touch') return;
      const t = e.target as HTMLElement;
      const disabled = t.closest?.('button:disabled');
      if (disabled) { this.blocked(); return; }
      this.el.classList.remove('press');
      void this.el.offsetWidth; // restart the spring animation
      this.el.classList.add('press');
      this.ripple();
    });
    window.addEventListener('pointerup', () => this.el.classList.remove('press'));
    document.addEventListener('pointerleave', () => this.el.classList.add('hidden'));
    document.documentElement.addEventListener('mouseleave', () => this.el.classList.add('hidden'));
    window.addEventListener('blur', () => this.el.classList.add('hidden'));
    // keep hover state in sync with keyboard panning even when the mouse is still
    const tick = () => { if (this.enabled) this.refresh(); requestAnimationFrame(tick); };
    requestAnimationFrame(tick);
  }

  setEnabled(on: boolean) {
    this.enabled = on;
    document.documentElement.classList.toggle('hh-cursor-on', on);
    this.el.classList.toggle('hidden', !on || this.x < 0);
  }

  setDragging(d: boolean) { this.dragging = d; this.refresh(); }

  setBadge(b: CursorBadge) {
    if (b === this.badge) return;
    this.badge = b;
    this.badgeEl.innerHTML = b ? `<svg width="16" height="16" viewBox="0 0 16 16">${BADGES[b]}</svg>` : '';
    this.el.classList.toggle('has-badge', !!b);
  }

  /** Muted-crimson tint + shake for an invalid click. */
  blocked() {
    this.el.classList.remove('blocked');
    void this.el.offsetWidth;
    this.el.classList.add('blocked');
    setTimeout(() => this.el.classList.remove('blocked'), 450);
  }

  private refresh() {
    const grab = this.dragging || this.keyPanning();
    const hover = !grab && (this.domHover || (this.overCanvas && this.ghostHover()));
    this.el.classList.toggle('grab', grab);
    this.el.classList.toggle('hover', hover);
  }

  private ripple() {
    if (!this.enabled) return;
    const r = document.createElement('div');
    r.className = 'cur-ripple';
    r.style.transform = `translate3d(${this.x}px, ${this.y}px, 0)`;
    for (let i = 0; i < 6; i++) {
      const sp = document.createElement('i');
      sp.style.setProperty('--a', `${i * 60 + 15}deg`);
      r.appendChild(sp);
    }
    document.body.appendChild(r);
    setTimeout(() => r.remove(), 600);
  }
}
