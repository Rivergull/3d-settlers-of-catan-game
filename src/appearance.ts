import { settings } from './settings';
import { BORDERS, MUSIC, TABLETOPS, THEMES, type BorderId, type MusicId, type TabletopId, type ThemeId } from './scene/theme';

/**
 * Switch the board theme. With presets on, Christmas Wonderland also swaps in the snowy quilt
 * tabletop, frosted candy-cane border and (unless music was picked by hand) the Holiday track;
 * switching back restores what was there before. Every piece stays independently overridable.
 */
export function chooseTheme(id: ThemeId) {
  const s = settings.get();
  if (s.theme === id) return;
  const patch: Partial<typeof s> = { theme: id };
  if (s.themePresets) {
    if (id === 'christmas') {
      patch.prevLook = { tabletop: s.tabletop, border: s.border };
      patch.tabletop = 'snow';
      patch.border = 'candy';
      if (!s.musicTouched) { patch.prevMusic = s.music; patch.music = 'holiday'; }
    } else {
      if (s.prevLook) {
        if (s.tabletop === 'snow') patch.tabletop = s.prevLook.tabletop;
        if (s.border === 'candy') patch.border = s.prevLook.border;
      }
      patch.prevLook = null;
      if (!s.musicTouched && s.music === 'holiday' && s.prevMusic) patch.music = s.prevMusic;
      patch.prevMusic = null;
    }
  }
  settings.set(patch);
}

export const chooseTabletop = (id: TabletopId) => settings.set({ tabletop: id });
export const chooseBorder = (id: BorderId) => settings.set({ border: id });
export const chooseMusic = (id: MusicId) => settings.set({ music: id, musicTouched: true });

/** Swatch picker markup shared by Settings and the New Game screen. */
export function swatches(kind: 'theme' | 'tabletop' | 'border', current: string, compact = false): string {
  const list = kind === 'theme' ? THEMES : kind === 'tabletop' ? TABLETOPS : BORDERS;
  return `<div class="swatch-grid ${kind}${compact ? ' compact' : ''}">${list.map((it) => `<button class="swatch-pick${it.id === current ? ' on' : ''}" data-look="${kind}" data-v="${it.id}" title="${it.blurb}">
    <i class="sw-prev" style="background:${it.swatch}"></i><b>${it.name}</b>${compact ? '' : `<span>${it.blurb}</span>`}</button>`).join('')}</div>`;
}

export function musicPicker(current: MusicId): string {
  return `<div class="music-grid">${MUSIC.map((m) => `<button class="music-pick${m.id === current ? ' on' : ''}" data-music="${m.id}"><b>${m.name}</b><span>${m.blurb}</span></button>`).join('')}</div>`;
}

/** Wire swatch/music buttons inside a container. */
export function bindLookButtons(root: HTMLElement, after: () => void) {
  root.querySelectorAll<HTMLButtonElement>('[data-look]').forEach((b) => (b.onclick = () => {
    const v = b.dataset.v!;
    if (b.dataset.look === 'theme') chooseTheme(v as ThemeId);
    else if (b.dataset.look === 'tabletop') chooseTabletop(v as TabletopId);
    else chooseBorder(v as BorderId);
    after();
  }));
  root.querySelectorAll<HTMLButtonElement>('[data-music]').forEach((b) => (b.onclick = () => { chooseMusic(b.dataset.music as MusicId); after(); }));
}
