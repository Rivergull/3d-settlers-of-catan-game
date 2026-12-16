/**
 * Custom background music: a YouTube video/playlist (IFrame Player API, loaded on demand), a direct
 * audio URL or internet-radio stream, or a local file picked by the player (object URL).
 * Exactly one source is live at a time; volume follows Master × Music × Mute.
 */

export interface YouTubeRef { videoId?: string; list?: string }

const ID = /^[A-Za-z0-9_-]{11}$/;

/** Parse YouTube watch / youtu.be / shorts / embed / live / playlist links. Returns null if not YouTube. */
export function parseYouTube(raw: string): YouTubeRef | null {
  const text = raw.trim();
  if (!text) return null;
  let u: URL;
  try { u = new URL(/^[a-z]+:\/\//i.test(text) ? text : `https://${text}`); } catch { return null; }
  const host = u.hostname.replace(/^(www\.|m\.|music\.)/, '');
  let videoId: string | undefined;
  if (host === 'youtu.be') videoId = u.pathname.split('/')[1];
  else if (host === 'youtube.com' || host === 'youtube-nocookie.com') {
    const parts = u.pathname.split('/').filter(Boolean);
    if (parts[0] === 'watch') videoId = u.searchParams.get('v') ?? undefined;
    else if (['shorts', 'embed', 'live', 'v'].includes(parts[0])) videoId = parts[1];
    else if (parts[0] !== 'playlist') return null;
  } else return null;
  const list = u.searchParams.get('list') ?? undefined;
  const ref: YouTubeRef = {};
  if (videoId && ID.test(videoId)) ref.videoId = videoId;
  if (list && /^[A-Za-z0-9_-]{10,}$/.test(list)) ref.list = list;
  return ref.videoId || ref.list ? ref : null;
}

/** True for things an <audio> element can try: http(s) or blob/data URLs. */
export function isDirectAudio(raw: string): boolean {
  return /^(https?:|blob:|data:audio\/)/i.test(raw.trim());
}

export type CustomState = 'idle' | 'loading' | 'playing' | 'paused' | 'error';

// Minimal typings for the parts of the IFrame API we use.
interface YTPlayer {
  playVideo(): void; pauseVideo(): void; stopVideo(): void; seekTo(s: number, allow: boolean): void;
  setVolume(v: number): void; mute(): void; unMute(): void; setLoop(b: boolean): void;
  getPlayerState(): number; destroy(): void;
}
interface YTNamespace { Player: new (el: HTMLElement, opts: unknown) => YTPlayer }
declare global { interface Window { YT?: YTNamespace; onYouTubeIframeAPIReady?: () => void } }

let apiPromise: Promise<YTNamespace> | null = null;
function loadYouTubeApi(): Promise<YTNamespace> {
  if (window.YT?.Player) return Promise.resolve(window.YT);
  if (apiPromise) return apiPromise;
  apiPromise = new Promise<YTNamespace>((resolve, reject) => {
    const prev = window.onYouTubeIframeAPIReady;
    const timer = window.setTimeout(() => { apiPromise = null; reject(new Error('timeout')); }, 15000);
    window.onYouTubeIframeAPIReady = () => { prev?.(); window.clearTimeout(timer); resolve(window.YT!); };
    const s = document.createElement('script');
    s.src = 'https://www.youtube.com/iframe_api';
    s.async = true;
    s.onerror = () => { window.clearTimeout(timer); apiPromise = null; s.remove(); reject(new Error('network')); };
    document.head.appendChild(s);
  });
  return apiPromise;
}

const SERVE_HINT = 'Pages opened from file:// are often refused by YouTube: serve the folder (npx serve . or python -m http.server) and open http://localhost, try another video, or use “Load Local Audio File”.';

export class CustomMusic {
  state: CustomState = 'idle';
  status = 'No custom source loaded.';
  /** What is loaded: 'youtube', 'audio' (URL/stream) or 'file'. */
  kind: 'youtube' | 'audio' | 'file' | null = null;
  onStatus: ((state: CustomState, msg: string) => void) | null = null;

  private loop = true;
  private volume = 0.5;
  private active = false;
  private audio: HTMLAudioElement | null = null;
  private objectUrl: string | null = null;
  private yt: YTPlayer | null = null;
  private ytHost: HTMLDivElement | null = null;
  private ytLoop: { videoId?: string; list?: string } = {};
  private label = '';
  private token = 0;

  private set(state: CustomState, msg: string) {
    this.state = state;
    this.status = msg;
    this.onStatus?.(state, msg);
  }

  /** Master × Music × Mute in 0..1. */
  setVolume(v: number) {
    this.volume = Math.max(0, Math.min(1, v));
    if (this.audio) this.audio.volume = this.volume;
    if (this.yt) { try { this.yt.setVolume(Math.round(this.volume * 100)); if (this.volume === 0) this.yt.mute(); else this.yt.unMute(); } catch { /* player not ready */ } }
  }

  setLoop(on: boolean) {
    this.loop = on;
    if (this.audio) this.audio.loop = on;
    if (this.yt) { try { this.yt.setLoop(on); } catch { /* not ready */ } }
  }

  get hasSource() { return this.kind !== null; }
  /** Diagnostics for the debug hook. */
  get info() { return { state: this.state, kind: this.kind, status: this.status, volume: this.audio ? this.audio.volume : this.volume, loop: this.audio ? this.audio.loop : this.loop, mediaPaused: this.audio ? this.audio.paused : null, yt: !!this.yt }; }
  get playing() { return this.state === 'playing'; }

  /**
   * Whether the custom source is the selected music. Deactivating pauses it; activating resumes a
   * loaded source (it is never auto-started otherwise).
   */
  setActive(on: boolean) {
    if (on === this.active) return;
    this.active = on;
    if (!on) this.pause();
    else if (this.hasSource) this.play();
    else this.set('idle', 'Paste a YouTube or audio link above and press Load & Play, or load a local file.');
  }

  /** Load a YouTube link or a direct audio/stream URL and start playing it. */
  load(raw: string) {
    const url = raw.trim();
    if (!url) { this.set('error', 'Paste a YouTube link or a direct audio URL first.'); return; }
    const yt = parseYouTube(url);
    if (yt) { void this.loadYouTube(yt); return; }
    if (!isDirectAudio(url)) { this.set('error', 'That doesn’t look like a link. Use a YouTube URL or a direct .mp3 / .ogg / .wav / .m4a or radio stream URL starting with https://'); return; }
    this.teardown();
    this.kind = 'audio';
    this.label = decodeURIComponent(url.split(/[?#]/)[0].split('/').pop() || url) || 'stream';
    this.startAudio(url);
  }

  /** Play a file chosen with <input type=file>. */
  loadFile(file: File) {
    this.teardown();
    this.kind = 'file';
    this.objectUrl = URL.createObjectURL(file);
    this.label = file.name;
    this.startAudio(this.objectUrl);
  }

  play() {
    if (this.audio) {
      this.set('loading', `Starting ${this.label}…`);
      this.audio.play().then(() => this.set('playing', `Playing ${this.label}${this.loop && this.kind !== 'audio' ? ' (loop)' : ''}`))
        .catch((e: DOMException) => this.audioPlayFailed(e));
    } else if (this.yt) {
      try { this.yt.playVideo(); } catch { /* not ready yet: onReady plays */ }
    } else this.set('idle', 'No custom source loaded.');
  }

  pause() {
    if (this.audio && !this.audio.paused) this.audio.pause();
    if (this.yt) { try { this.yt.pauseVideo(); } catch { /* not ready */ } }
    if (this.hasSource && this.state !== 'error') this.set('paused', `Paused: ${this.label}`);
  }

  toggle() {
    if (!this.hasSource) { this.set('idle', 'Load a link or a local file first.'); return; }
    if (this.state === 'playing' || this.state === 'loading') this.pause(); else this.play();
  }

  /** Fully release the current source (audio element, object URL, YouTube iframe). */
  teardown() {
    this.token++;
    if (this.audio) {
      const a = this.audio;
      a.onerror = a.onended = a.onplaying = a.onwaiting = null;
      a.pause();
      a.removeAttribute('src');
      a.load();
      this.audio = null;
    }
    if (this.objectUrl) { URL.revokeObjectURL(this.objectUrl); this.objectUrl = null; }
    if (this.yt) { try { this.yt.destroy(); } catch { /* ignore */ } this.yt = null; }
    this.ytHost?.remove();
    this.ytHost = null;
    this.kind = null;
    this.state = 'idle';
  }

  // ───────────────────────── <audio> ─────────────────────────

  private startAudio(src: string) {
    const a = new Audio();
    a.preload = 'auto';
    a.loop = this.loop;
    a.volume = this.volume;
    const token = this.token;
    a.onerror = () => {
      if (token !== this.token) return;
      const code = a.error?.code;
      const why = code === 2 ? 'a network error interrupted the download'
        : code === 3 ? 'the audio could not be decoded'
        : code === 4 ? 'the format is unsupported, the link is not a direct audio file, or the server refused it (404 / CORS)'
        : 'the source failed to load';
      this.set('error', `Couldn’t play ${this.label}: ${why}. Try another URL, or “Load Local Audio File”.${location.protocol === 'file:' ? ' Some hosts refuse pages opened from file://: serving the folder (npx serve . or python -m http.server) can help.' : ''}`);
    };
    a.onended = () => { if (token === this.token && !this.loop) this.set('paused', `Finished: ${this.label}`); };
    a.onwaiting = () => { if (token === this.token && this.state === 'playing') this.set('loading', `Buffering ${this.label}…`); };
    a.onplaying = () => { if (token === this.token) this.set('playing', `Playing ${this.label}${this.loop && this.kind !== 'audio' ? ' (loop)' : ''}`); };
    a.src = src;
    this.audio = a;
    if (this.active) this.play(); else this.set('paused', `Loaded ${this.label}`);
  }

  private audioPlayFailed(e: DOMException) {
    if (e?.name === 'NotAllowedError') this.set('paused', 'Your browser blocked autoplay: press Play to start.');
    else if (e?.name === 'AbortError') { /* replaced by a newer load */ }
    else if (this.state !== 'error') this.set('error', `Couldn’t start ${this.label}: ${e?.message ?? 'unknown error'}.`);
  }

  // ───────────────────────── YouTube ─────────────────────────

  private async loadYouTube(ref: YouTubeRef) {
    this.teardown();
    const token = this.token;
    this.kind = 'youtube';
    this.label = ref.videoId ? `YouTube video ${ref.videoId}` : 'YouTube playlist';
    this.ytLoop = ref;
    this.set('loading', `Loading the YouTube player…${location.protocol === 'file:' ? ' (file:// pages are often blocked by YouTube)' : ''}`);
    let YT: YTNamespace;
    try { YT = await loadYouTubeApi(); } catch (err) {
      if (token !== this.token) return;
      this.kind = null;
      this.set('error', `Couldn’t reach YouTube (${(err as Error).message === 'timeout' ? 'timed out' : 'network blocked or offline'}). Check your connection, or use a direct audio URL or “Load Local Audio File”.`);
      return;
    }
    if (token !== this.token) return;
    // 200×200, off-screen, invisible and non-interactive: audio only.
    const host = document.createElement('div');
    host.className = 'yt-host';
    host.setAttribute('aria-hidden', 'true');
    host.style.cssText = 'position:fixed;left:-240px;top:0;width:200px;height:200px;opacity:0;pointer-events:none;overflow:hidden;z-index:-1';
    const mount = document.createElement('div');
    host.appendChild(mount);
    document.body.appendChild(host);
    this.ytHost = host;
    const vars: Record<string, string | number> = { autoplay: 1, controls: 0, disablekb: 1, fs: 0, iv_load_policy: 3, playsinline: 1, rel: 0, loop: this.loop ? 1 : 0 };
    if (ref.list) { vars.listType = 'playlist'; vars.list = ref.list; } else if (ref.videoId) vars.playlist = ref.videoId; // loop=1 needs playlist=<id> for one video
    if (location.protocol.startsWith('http')) vars.origin = location.origin;
    this.yt = new YT.Player(mount, {
      width: 200, height: 200, videoId: ref.videoId, playerVars: vars,
      events: {
        onReady: () => {
          if (token !== this.token || !this.yt) return;
          this.setVolume(this.volume);
          try { this.yt.setLoop(this.loop); } catch { /* ignore */ }
          if (this.active) this.yt.playVideo(); else this.set('paused', `Loaded ${this.label}`);
        },
        onStateChange: (e: { data: number }) => {
          if (token !== this.token || !this.yt) return;
          if (e.data === 1) this.set('playing', `Playing ${this.label}${this.loop ? ' (loop)' : ''}`);
          else if (e.data === 2) { if (this.state !== 'paused') this.set('paused', `Paused: ${this.label}`); }
          else if (e.data === 3) { if (this.state !== 'playing') this.set('loading', `Buffering ${this.label}…`); }
          else if (e.data === 0) {
            // Backup loop for single videos (loop=1 can be ignored by some embeds).
            if (this.loop && this.active) { this.yt.seekTo(0, true); this.yt.playVideo(); }
            else this.set('paused', `Finished: ${this.label}`);
          }
        },
        onError: (e: { data: number }) => {
          if (token !== this.token) return;
          const c = e.data;
          const msg = c === 2 ? 'That YouTube link has an invalid video ID.'
            : c === 5 ? 'The browser can’t play this video’s audio (HTML5 player error).'
            : c === 100 ? 'That video was removed or is private.'
            : c === 101 || c === 150 ? 'The video’s owner doesn’t allow it to be embedded.'
            : c === 153 ? 'YouTube refused the embed because this page has no web origin.'
            : `YouTube reported error ${c}.`;
          this.set('error', `${msg} (error ${c}) ${SERVE_HINT}`);
        },
      },
    });
  }
}
