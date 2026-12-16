import type { Input } from '../input';
import type { CustomMusic, CustomState } from '../audio/customMusic';
import { bindLookButtons, musicPicker, swatches } from '../appearance';
import { ACTIONS, DEFAULT_BINDINGS, keyLabel, rebind, settings, type ActionId, type Settings } from '../settings';

export const TUTORIALS: { id: string; title: string; blurb: string }[] = [
  { id: 'base', title: 'Base Game Basics', blurb: 'Setup, pips, rolling, the robber, trading, building and awards.' },
  { id: 'tides', title: 'Tides & Isles Guide', blurb: 'Ships, moving open ships, gold fields, the pirate, island bonuses, fog.' },
  { id: 'keeps', title: 'Keeps & Knights Guide', blurb: 'Commodities, three dice, barbarians, knights, walls, improvements, progress cards.' },
  { id: 'grand', title: 'Grand Table (5–6 players)', blurb: 'The larger island and the paired-turn rule.' },
];

const GEAR = '<svg width="15" height="15" viewBox="0 0 24 24" fill="currentColor"><path d="M19.4 13a7.6 7.6 0 0 0 0-2l2.1-1.6-2-3.4-2.5 1a7.4 7.4 0 0 0-1.7-1L15 3.3h-4L10.7 6a7.4 7.4 0 0 0-1.7 1l-2.5-1-2 3.4L6.6 11a7.6 7.6 0 0 0 0 2l-2.1 1.6 2 3.4 2.5-1a7.4 7.4 0 0 0 1.7 1l.3 2.7h4l.3-2.7a7.4 7.4 0 0 0 1.7-1l2.5 1 2-3.4zM13 15.5a3.5 3.5 0 1 1 0-7 3.5 3.5 0 0 1 0 7z" transform="translate(-1 0)"/></svg>';
export const ICON_GEAR = GEAR;
export const ICON_SPEAKER = (muted: boolean) => `<svg width="15" height="15" viewBox="0 0 24 24" fill="currentColor"><path d="M4 9h4l5-4v14l-5-4H4z"/>${muted
  ? '<path d="M16 9l6 6M22 9l-6 6" stroke="currentColor" stroke-width="2" fill="none"/>'
  : '<path d="M16 8.5a5 5 0 0 1 0 7M18.5 6a8.5 8.5 0 0 1 0 12" stroke="currentColor" stroke-width="1.8" fill="none"/>'}</svg>`;

/** Translucent tabletop settings modal; every control applies live and persists. */
const esc = (t: string) => t.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]!));

/** Refresh every custom-music status readout and Play/Pause label on screen. */
export function renderCustomStatus(state: CustomState, msg: string) {
  document.querySelectorAll<HTMLElement>('.cm-status').forEach((el) => { el.textContent = msg; el.dataset.state = state; });
  document.querySelectorAll<HTMLElement>('[data-cm="toggle"]').forEach((b) => { b.textContent = state === 'playing' || state === 'loading' ? '❚❚ Pause' : '▶ Play'; });
}

export function openSettings(input: Input, startTutorial: (id: string) => void, initialTab = 'audio', custom?: CustomMusic) {
  if (document.querySelector('.settings-modal')) return;
  const back = document.createElement('div');
  back.className = 'backdrop';
  const m = document.createElement('div');
  m.className = 'modal settings-modal';
  back.appendChild(m);
  const close = () => { input.listening = false; back.remove(); window.removeEventListener('keydown', capture, true); };
  back.addEventListener('click', (e) => { if (e.target === back) close(); });
  let tab = initialTab;
  let listening: { id: ActionId; slot: 0 | 1 } | null = null;
  let warn = '';
  let cmDraft = settings.get().customUrl;

  const capture = (e: KeyboardEvent) => {
    if (!listening) return;
    e.preventDefault();
    e.stopPropagation();
    if (e.code === 'Escape') { listening = null; input.listening = false; warn = ''; draw(); return; }
    const displaced = rebind(listening.id, listening.slot, e.code);
    const label = ACTIONS.find((a) => a.id === listening!.id)!.label;
    warn = displaced ? `${keyLabel(e.code)} was bound to “${ACTIONS.find((a) => a.id === displaced)!.label}” — swapped with “${label}”.` : '';
    listening = null;
    setTimeout(() => (input.listening = false), 0);
    draw();
  };
  window.addEventListener('keydown', capture, true);

  const slider = (key: keyof Settings, label: string, min = 0, max = 1, step = 0.01, fmt = (v: number) => `${Math.round(v * 100)}%`) => {
    const v = settings.get()[key] as number;
    return `<label class="set-row"><span>${label}</span><input type="range" data-key="${key}" min="${min}" max="${max}" step="${step}" value="${v}"><b data-out="${key}">${fmt(v)}</b></label>`;
  };
  const toggle = (key: keyof Settings, label: string, hint = '') =>
    `<label class="set-row"><span>${label}${hint ? `<small>${hint}</small>` : ''}</span><button class="switch ${settings.get()[key] ? 'on' : ''}" data-toggle="${key}"><i></i></button><b></b></label>`;
  const seg = (key: keyof Settings, label: string, opts: [string | number, string][]) =>
    `<div class="set-row"><span>${label}</span><div class="seg">${opts.map(([v, l]) => `<button data-seg="${key}" data-v="${v}" class="${settings.get()[key] === v ? 'on' : ''}">${l}</button>`).join('')}</div><b></b></div>`;

  function draw() {
    const s = settings.get();
    const tabs = [['audio', 'Audio'], ['appearance', 'Appearance'], ['controls', 'Controls & Hotkeys'], ['gameplay', 'Gameplay & Display'], ['tutorials', 'Tutorials']];
    let body = '';
    if (tab === 'audio') {
      body = slider('master', 'Master volume') + slider('sfx', 'Sound effects') + slider('ui', 'UI clicks & feedback') +
        slider('ambient', 'Ambient ocean & tabletop') + slider('musicVol', 'Music volume') + toggle('muted', 'Mute all sound') +
        `<h4 class="set-sub">Background music</h4>` + musicPicker(s.music) +
        (s.music === 'custom' && custom ? `<div class="custom-music">
          <div class="cm-row"><input type="text" class="cm-url" spellcheck="false" autocomplete="off" placeholder="YouTube link (watch, youtu.be, shorts, playlist) or direct .mp3 / .ogg / .wav / .m4a / radio stream URL" value="${esc(cmDraft)}">
          <button class="btn gold" data-cm="load">Load &amp; Play</button></div>
          <div class="cm-row"><button class="btn" data-cm="toggle">${custom.playing ? '❚❚ Pause' : '▶ Play'}</button>
          <button class="btn" data-cm="file">Load Local Audio File…</button><input type="file" accept="audio/*" data-cm-file hidden>
          <label class="cm-loop"><button class="switch ${s.customLoop ? 'on' : ''}" data-toggle="customLoop"><i></i></button><span>Loop</span></label></div>
          <div class="cm-status" data-state="${custom.state}">${esc(custom.status)}</div>
        </div>` : '') +
        `<p class="set-note">${s.music === 'custom' ? 'YouTube plays through a hidden embedded player. Volume follows Master × Music. Local files stay on your device.' : 'Generated live in your browser: no audio files. Tracks crossfade when switched.'}</p>`;
    } else if (tab === 'appearance') {
      body = `<h4 class="set-sub">Board theme</h4>${swatches('theme', s.theme)}` +
        toggle('themePresets', 'Matching Wonderland presets', 'Theme also switches the tabletop, border and music (unless you picked music)') +
        toggle('snow', 'Falling snow', 'Christmas Wonderland only') +
        `<h4 class="set-sub">Tabletop</h4>${swatches('tabletop', s.tabletop)}` +
        `<h4 class="set-sub">Board border</h4>${swatches('border', s.border)}`;
    } else if (tab === 'controls') {
      let lastGroup = '';
      body = `<p class="set-note">Click a key, then press the new key. <b>Esc</b> cancels. Conflicts are swapped automatically.</p>
        ${warn ? `<div class="set-warn">${warn}</div>` : ''}<div class="binds">`;
      for (const a of ACTIONS) {
        if (a.group !== lastGroup) { body += `<div class="bind-group">${a.group}</div>`; lastGroup = a.group; }
        const [p, q] = s.bindings[a.id];
        const cell = (slot: 0 | 1, code: string | null) => {
          const on = listening && listening.id === a.id && listening.slot === slot;
          return `<button class="keycap ${on ? 'listening' : ''}" data-bind="${a.id}" data-slot="${slot}">${on ? 'Press a key…' : keyLabel(code)}</button>`;
        };
        body += `<div class="bind-row"><span>${a.label}</span>${cell(0, p)}${cell(1, q)}</div>`;
        if (a.id === 'panDown') {
          const combo = (id: ActionId, slot: 0 | 1) => { const c = s.bindings[id][slot]; return c ? `<kbd class="keycap fixed">Shift + ${keyLabel(c)}</kbd>` : '<kbd class="keycap fixed">—</kbd>'; };
          body += `<div class="bind-row zoom-row"><span>Zoom in <small>Shift + Pan forward</small></span>${combo('panUp', 0)}${combo('panUp', 1)}</div>`;
          body += `<div class="bind-row zoom-row"><span>Zoom out <small>Shift + Pan back</small></span>${combo('panDown', 0)}${combo('panDown', 1)}</div>`;
        }
      }
      body += '</div><div class="btns" style="justify-content:flex-start"><button class="btn" data-reset>Reset to defaults</button></div>';
    } else if (tab === 'gameplay') {
      body = seg('speed', 'Bot turn speed', [[1, '1×'], [2, '2×'], [0, 'Instant']]) +
        toggle('follow', 'Auto-follow camera', 'Gently pans toward bot actions') +
        toggle('customCursor', 'Animated tabletop cursor', 'Off = native OS cursor') +
        slider('panSensitivity', 'Camera pan sensitivity', 0.25, 2.5, 0.05, (v) => `${v.toFixed(2)}×`) +
        toggle('showFps', 'Show FPS / performance stats') +
        seg('quality', 'Graphics quality', [['high', 'High'], ['medium', 'Medium'], ['low', 'Low']]) +
        seg('fiveSixRule', '5–6 player turn rule', [['paired', 'Paired Players'], ['sbp', 'Special Build Phase']]) +
        toggle('playerTrades', 'Trading between players', 'Off = no offers to or from rivals; bank & harbour trades still work. Applies immediately');
    } else {
      const seen = s.seenTutorials;
      body = '<p class="set-note">Interactive guided tours with highlighted board pieces and HUD panels.</p><div class="tut-grid">' +
        TUTORIALS.map((t) => `<button class="tut-pick" data-tut="${t.id}"><b>${t.title}</b><span>${t.blurb}</span><em class="tut-start">${seen[t.id] ? 'Replay' : 'Start'} ▸</em></button>`).join('') + '</div>';
    }
    m.innerHTML = `<div class="set-head"><h2>${GEAR} Settings</h2><button class="btn" data-dismiss>Close</button></div>
      <div class="tabs">${tabs.map(([k, l]) => `<button data-tab="${k}" class="${tab === k ? 'on' : ''}">${l}</button>`).join('')}</div>
      <div class="set-body">${body}</div>`;
    m.querySelector('[data-dismiss]')!.addEventListener('click', close);
    m.querySelectorAll<HTMLButtonElement>('[data-tab]').forEach((b) => (b.onclick = () => { tab = b.dataset.tab!; listening = null; input.listening = false; draw(); }));
    m.querySelectorAll<HTMLInputElement>('input[type=range]').forEach((inp) => {
      inp.oninput = () => {
        const k = inp.dataset.key as keyof Settings;
        const v = parseFloat(inp.value);
        settings.set({ [k]: v } as Partial<Settings>);
        const out = m.querySelector(`[data-out="${k}"]`)!;
        out.textContent = k === 'panSensitivity' ? `${v.toFixed(2)}×` : `${Math.round(v * 100)}%`;
      };
    });
    m.querySelectorAll<HTMLButtonElement>('[data-toggle]').forEach((b) => (b.onclick = () => {
      const k = b.dataset.toggle as keyof Settings;
      settings.set({ [k]: !settings.get()[k] } as Partial<Settings>);
      draw();
    }));
    m.querySelectorAll<HTMLButtonElement>('[data-seg]').forEach((b) => (b.onclick = () => {
      const k = b.dataset.seg as keyof Settings;
      const raw = b.dataset.v!;
      settings.set({ [k]: /^\d+$/.test(raw) ? Number(raw) : raw } as Partial<Settings>);
      draw();
    }));
    m.querySelectorAll<HTMLButtonElement>('[data-bind]').forEach((b) => (b.onclick = () => {
      listening = { id: b.dataset.bind as ActionId, slot: Number(b.dataset.slot) as 0 | 1 };
      input.listening = true;
      warn = '';
      draw();
    }));
    m.querySelector('[data-reset]')?.addEventListener('click', () => { settings.set({ bindings: structuredClone(DEFAULT_BINDINGS) }); warn = 'All hotkeys restored to defaults.'; draw(); });
    m.querySelectorAll<HTMLButtonElement>('[data-tut]').forEach((b) => (b.onclick = () => { close(); startTutorial(b.dataset.tut!); }));
    const url = m.querySelector<HTMLInputElement>('.cm-url');
    if (url && custom) {
      const loadNow = () => {
        cmDraft = url.value.trim();
        custom.load(cmDraft);
        settings.set({ customUrl: cmDraft, music: 'custom', musicTouched: true });
      };
      url.oninput = () => { cmDraft = url.value; };
      url.onkeydown = (e) => { if (e.key === 'Enter') { e.preventDefault(); loadNow(); } };
      m.querySelector<HTMLButtonElement>('[data-cm="load"]')!.onclick = loadNow;
      m.querySelector<HTMLButtonElement>('[data-cm="toggle"]')!.onclick = () => {
        if (!custom.hasSource && cmDraft.trim()) loadNow(); else custom.toggle();
      };
      const file = m.querySelector<HTMLInputElement>('[data-cm-file]')!;
      m.querySelector<HTMLButtonElement>('[data-cm="file"]')!.onclick = () => file.click();
      file.onchange = () => {
        const f = file.files?.[0];
        if (!f) return;
        custom.loadFile(f);
        settings.set({ music: 'custom', musicTouched: true });
        file.value = '';
      };
    }
    const bodyEl = m.querySelector<HTMLElement>('.set-body')!;
    bindLookButtons(m, () => { const y = bodyEl.scrollTop; draw(); m.querySelector<HTMLElement>('.set-body')!.scrollTop = y; });
  }
  draw();
  document.body.appendChild(back);
}
