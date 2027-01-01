import { eventBus } from '../../state/eventBus';
import { useGameStore } from '../../state/gameStore';

export type MusicTheme = 'menu' | 'exploration' | 'battle' | 'boss_phase2';

export type MusicContextId =
  | 'menu'
  | 'hamlet_tavern'
  | 'cove'
  | 'pen_hir'
  | 'yeun_elez'
  | 'brasparts'
  | 'roch_ruz'
  | 'battle'
  | 'boss_phase2';

type StingerKey = 'counter' | 'menhir' | 'victory';

interface ManifestContextEntry {
  file: string;
  fallback: string;
  installed: boolean;
  loop?: boolean;
  volume?: number;
  filterHz?: number;
  label?: string;
}

interface ManifestStingerEntry {
  file: string;
  installed: boolean;
}

interface TracksManifest {
  version: number;
  defaultFallback: string;
  contexts: Record<MusicContextId, ManifestContextEntry>;
  stingers: Record<StingerKey, ManifestStingerEntry>;
}

const DEFAULT_MANIFEST: TracksManifest = {
  version: 1,
  defaultFallback: 'theme_exploration.mp3',
  contexts: {
    menu: {
      file: 'theme_exploration.mp3',
      fallback: 'theme_exploration.mp3',
      installed: true,
      loop: true,
      volume: 0.88,
      filterHz: 1800,
    },
    hamlet_tavern: {
      file: 'theme_hamlet.mp3',
      fallback: 'theme_exploration.mp3',
      installed: false,
      loop: true,
      volume: 0.92,
      filterHz: 5600,
    },
    cove: {
      file: 'theme_exploration.mp3',
      fallback: 'theme_exploration.mp3',
      installed: true,
      loop: true,
      volume: 1.0,
      filterHz: 18000,
    },
    pen_hir: {
      file: 'theme_pen_hir.mp3',
      fallback: 'theme_exploration.mp3',
      installed: false,
      loop: true,
      volume: 1.0,
      filterHz: 18000,
    },
    yeun_elez: {
      file: 'theme_yeun_elez.mp3',
      fallback: 'theme_exploration.mp3',
      installed: false,
      loop: true,
      volume: 0.94,
      filterHz: 4200,
    },
    brasparts: {
      file: 'theme_brasparts.mp3',
      fallback: 'theme_exploration.mp3',
      installed: false,
      loop: true,
      volume: 0.96,
      filterHz: 12000,
    },
    roch_ruz: {
      file: 'theme_roch_ruz.mp3',
      fallback: 'theme_exploration.mp3',
      installed: false,
      loop: true,
      volume: 1.0,
      filterHz: 18000,
    },
    battle: {
      file: 'theme_battle.mp3',
      fallback: 'theme_battle.mp3',
      installed: true,
      loop: true,
      volume: 1.0,
      filterHz: 18000,
    },
    boss_phase2: {
      file: 'theme_boss_phase2.mp3',
      fallback: 'theme_battle.mp3',
      installed: true,
      loop: true,
      volume: 1.05,
      filterHz: 18000,
    },
  },
  stingers: {
    counter: { file: 'stinger_parry_counter.mp3', installed: true },
    menhir: { file: 'stinger_menhir.mp3', installed: true },
    victory: { file: 'stinger_victory.mp3', installed: true },
  },
};

const CROSSFADE_SEC = 1.6;
const BOSS_PHASE2_CROSSFADE_SEC = 1.1;

// Authentic inharmonic bronze abbey bell partials for Boss Phase II toll burst ("Le Glas d'Ys")
const BRONZE_TOLL_PARTIALS: ReadonlyArray<readonly [number, number, number]> = [
  [0.5, 0.44, 5.2],
  [1.0, 0.42, 4.4],
  [1.183, 0.3, 3.6],
  [1.506, 0.2, 2.8],
  [2.0, 0.24, 2.3],
  [2.514, 0.11, 1.7],
  [3.011, 0.07, 1.3],
];

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

function midiToHz(midi: number): number {
  return 440 * Math.pow(2, (midi - 69) / 12);
}

function createEqualPowerCurve(from: number, to: number, samples = 64): Float32Array {
  const curve = new Float32Array(samples);
  const rising = to >= from;
  for (let i = 0; i < samples; i++) {
    const t = i / (samples - 1);
    if (rising) {
      curve[i] = from + (to - from) * Math.sin(t * Math.PI * 0.5);
    } else {
      curve[i] = to + (from - to) * Math.cos(t * Math.PI * 0.5);
    }
  }
  return curve;
}

interface MusicDeck {
  gain: GainNode;
  source: AudioBufferSourceNode | null;
  filename: string | null;
  stopTimerId: number | null;
}

class MusicEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private themeFilter: BiquadFilterNode | null = null;
  private musicDuckGain: GainNode | null = null;
  private decks: [MusicDeck, MusicDeck] | null = null;
  private activeDeckIndex: 0 | 1 = 0;

  private stingerGain: GainNode | null = null;
  private cueDryGain: GainNode | null = null;
  private cueWetGain: GainNode | null = null;

  private manifest: TracksManifest = DEFAULT_MANIFEST;
  private manifestLoaded = false;
  private fileBuffers = new Map<string, AudioBuffer>();
  private fileFetchInFlight = new Map<string, Promise<AudioBuffer | null>>();
  private stingerBuffers = new Map<StingerKey, AudioBuffer>();
  private loadingStarted = false;

  // Tiny emergency fallback drone ONLY if studio MP3 fetch fails completely offline
  private fallbackOscs: OscillatorNode[] = [];
  private fallbackActive = false;

  private currentTheme: MusicTheme = 'menu';
  private currentContext: MusicContextId = 'menu';
  private lastExplorationContext: MusicContextId = 'hamlet_tavern';
  private dialogueMuffled = false;
  private volume = 0.55;
  private muted = false;
  private initialized = false;
  private listenersBound = false;

  constructor() {
    this.bindEventBus();
    this.bindStoreAndGestures();
  }

  private bindEventBus(): void {
    eventBus.on('BOSS_PHASE_TWO', () => this.onBossPhaseTwo());
  }

  private bindStoreAndGestures(): void {
    if (typeof window === 'undefined' || this.listenersBound) return;
    this.listenersBound = true;

    const initial = useGameStore.getState();
    this.volume = clamp(initial.musicVolume, 0, 1);
    this.muted = initial.musicMuted;
    this.dialogueMuffled = initial.activeNpcId !== null;

    useGameStore.subscribe((state, prevState) => {
      if (state.activeNpcId !== prevState.activeNpcId) {
        const nextMuffled = state.activeNpcId !== null;
        if (nextMuffled !== this.dialogueMuffled) {
          this.dialogueMuffled = nextMuffled;
          this.updateThemeFilter();
        }
      }
    });

    const unlock = () => {
      this.init();
      window.removeEventListener('pointerdown', unlock);
      window.removeEventListener('keydown', unlock);
    };
    window.addEventListener('pointerdown', unlock, { passive: true });
    window.addEventListener('keydown', unlock, { passive: true });
  }

  private resolveAudioUrl(filename: string): string {
    const base = (import.meta.env?.BASE_URL || '/').replace(/\/+$/, '');
    return `${base}/audio/${filename}`;
  }

  public init(): void {
    if (typeof window === 'undefined') return;

    if (!this.ctx) {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return;

      try {
        this.ctx = new AudioCtx();
      } catch {
        return;
      }

      this.buildAudioGraph(this.ctx);
      this.initialized = true;
      void this.bootstrapManifestAndTracks();
    }

    if (this.ctx && this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
  }

  private buildAudioGraph(ctx: AudioContext): void {
    this.masterGain = ctx.createGain();
    this.masterGain.gain.value = this.muted ? 0 : this.volume;
    this.masterGain.connect(ctx.destination);

    this.themeFilter = ctx.createBiquadFilter();
    this.themeFilter.type = 'lowpass';
    this.themeFilter.frequency.value = this.computeTargetFilterHz();
    this.themeFilter.Q.value = 0.65;
    this.themeFilter.connect(this.masterGain);

    this.musicDuckGain = ctx.createGain();
    this.musicDuckGain.gain.value = 1.0;
    this.musicDuckGain.connect(this.themeFilter);

    // Dual-deck equal-power crossfader for seamless regional & combat transitions
    const deckAGain = ctx.createGain();
    deckAGain.gain.value = 0;
    deckAGain.connect(this.musicDuckGain);

    const deckBGain = ctx.createGain();
    deckBGain.gain.value = 0;
    deckBGain.connect(this.musicDuckGain);

    this.decks = [
      { gain: deckAGain, source: null, filename: null, stopTimerId: null },
      { gain: deckBGain, source: null, filename: null, stopTimerId: null },
    ];

    this.stingerGain = ctx.createGain();
    this.stingerGain.gain.value = 1.05;
    this.stingerGain.connect(this.masterGain);

    this.cueDryGain = ctx.createGain();
    this.cueDryGain.gain.value = 0.85;
    this.cueDryGain.connect(this.masterGain);

    this.cueWetGain = ctx.createGain();
    this.cueWetGain.gain.value = 0.56;
    const cueConvolver = ctx.createConvolver();
    cueConvolver.buffer = this.createChapelImpulseResponse(ctx, 2.6);
    const cueLp = ctx.createBiquadFilter();
    cueLp.type = 'lowpass';
    cueLp.frequency.value = 2600;
    this.cueWetGain.connect(cueConvolver);
    cueConvolver.connect(cueLp);
    cueLp.connect(this.masterGain);
  }

  private createChapelImpulseResponse(ctx: AudioContext, durationSec: number): AudioBuffer {
    const rate = ctx.sampleRate;
    const length = Math.floor(rate * durationSec);
    const buffer = ctx.createBuffer(2, length, rate);

    for (let ch = 0; ch < 2; ch++) {
      const data = buffer.getChannelData(ch);
      let lp = 0;
      for (let i = 0; i < length; i++) {
        const t = i / rate;
        const onset = Math.min(1, t / 0.016);
        const decay = Math.exp(-t * 1.85) * Math.pow(1 - t / durationSec, 2.0);
        const noise = (Math.random() + Math.random() - 1) * 0.9;
        const alpha = 0.08 + 0.18 * Math.exp(-t * 1.5);
        lp += alpha * (noise - lp);
        data[i] = lp * decay * onset * 0.82;
      }
    }
    return buffer;
  }

  private async loadTracksManifestOnce(): Promise<void> {
    if (this.manifestLoaded) return;
    this.manifestLoaded = true;
    try {
      const resp = await fetch(this.resolveAudioUrl('tracks.json'));
      if (!resp.ok) return;
      const json = (await resp.json()) as Partial<TracksManifest>;
      if (json && json.contexts && typeof json.contexts === 'object') {
        this.manifest = {
          version: typeof json.version === 'number' ? json.version : 1,
          defaultFallback:
            typeof json.defaultFallback === 'string'
              ? json.defaultFallback
              : DEFAULT_MANIFEST.defaultFallback,
          contexts: {
            ...DEFAULT_MANIFEST.contexts,
            ...(json.contexts as Record<MusicContextId, ManifestContextEntry>),
          },
          stingers: {
            ...DEFAULT_MANIFEST.stingers,
            ...((json.stingers ?? {}) as Record<StingerKey, ManifestStingerEntry>),
          },
        };
      }
    } catch {
      // Keep DEFAULT_MANIFEST cleanly without errors
    }
  }

  private resolveContextFile(contextId: MusicContextId): {
    filename: string;
    volume: number;
    filterHz: number;
  } {
    const entry = this.manifest.contexts[contextId] ?? this.manifest.contexts.cove;
    const filename = entry.installed
      ? entry.file
      : entry.fallback || this.manifest.defaultFallback;
    return {
      filename,
      volume: typeof entry.volume === 'number' ? clamp(entry.volume, 0.2, 1.2) : 1.0,
      filterHz: typeof entry.filterHz === 'number' ? clamp(entry.filterHz, 900, 18000) : 18000,
    };
  }

  private async bootstrapManifestAndTracks(): Promise<void> {
    if (this.loadingStarted || !this.ctx) return;
    this.loadingStarted = true;

    await this.loadTracksManifestOnce();

    // Preload currently needed context file + core installed tracks & stingers (NEVER fetching installed:false files -> 0 404s!)
    const activeResolved = this.resolveContextFile(this.currentContext);
    const initialBuf = await this.loadAudioFile(activeResolved.filename);
    if (initialBuf) {
      this.stopOfflineFallbackPad();
      this.transitionToContext(this.currentContext, 1.0);
    } else {
      this.startOfflineFallbackPad();
    }

    // Warm installed battle / boss_phase2 tracks & stingers in background
    const warmFiles = new Set<string>();
    const contextKeys: MusicContextId[] = ['cove', 'battle', 'boss_phase2'];
    for (const k of contextKeys) {
      const entry = this.manifest.contexts[k];
      if (entry?.installed && entry.file) warmFiles.add(entry.file);
    }
    warmFiles.forEach((f) => {
      void this.loadAudioFile(f);
    });

    const stingerKeys: StingerKey[] = ['counter', 'menhir', 'victory'];
    stingerKeys.forEach((key) => {
      const st = this.manifest.stingers[key];
      if (!st || !st.installed || !st.file) return;
      void this.loadAudioFile(st.file).then((buf) => {
        if (buf) this.stingerBuffers.set(key, buf);
      });
    });
  }

  private loadAudioFile(filename: string): Promise<AudioBuffer | null> {
    if (!this.ctx) return Promise.resolve(null);
    const cached = this.fileBuffers.get(filename);
    if (cached) return Promise.resolve(cached);

    const pending = this.fileFetchInFlight.get(filename);
    if (pending) return pending;

    const url = this.resolveAudioUrl(filename);
    const promise = (async () => {
      try {
        const resp = await fetch(url);
        if (!resp.ok) return null;
        const arrayBuf = await resp.arrayBuffer();
        if (!this.ctx || arrayBuf.byteLength === 0) return null;
        const decoded = await this.ctx.decodeAudioData(arrayBuf.slice(0));
        this.fileBuffers.set(filename, decoded);
        return decoded;
      } catch {
        return null;
      } finally {
        this.fileFetchInFlight.delete(filename);
      }
    })();

    this.fileFetchInFlight.set(filename, promise);
    return promise;
  }

  private computeTargetFilterHz(): number {
    if (this.dialogueMuffled || this.currentContext === 'menu') {
      return 1800;
    }
    const entry = this.manifest.contexts[this.currentContext];
    return typeof entry?.filterHz === 'number' ? clamp(entry.filterHz, 900, 18000) : 18000;
  }

  private updateThemeFilter(): void {
    if (!this.ctx || !this.themeFilter) return;
    const now = this.ctx.currentTime;
    const targetCutoff = this.computeTargetFilterHz();
    this.themeFilter.frequency.cancelScheduledValues(now);
    this.themeFilter.frequency.setTargetAtTime(targetCutoff, now, 0.38);
  }

  private rampGainEqualPower(gainNode: GainNode, target: number, durationSec: number, now: number): void {
    const dur = Math.max(0.05, durationSec);
    const startVal = clamp(gainNode.gain.value, 0, 1.25);
    const curve = createEqualPowerCurve(startVal, target);

    gainNode.gain.cancelScheduledValues(now);
    gainNode.gain.setValueAtTime(startVal, now);
    try {
      gainNode.gain.setValueCurveAtTime(curve, now + 0.005, dur);
    } catch {
      gainNode.gain.linearRampToValueAtTime(target, now + dur);
    }
  }

  private stopDeckSource(deck: MusicDeck): void {
    if (deck.stopTimerId !== null && typeof window !== 'undefined') {
      window.clearTimeout(deck.stopTimerId);
      deck.stopTimerId = null;
    }
    if (deck.source) {
      try {
        deck.source.stop();
        deck.source.disconnect();
      } catch {
        // ignore
      }
      deck.source = null;
    }
    deck.filename = null;
  }

  private transitionToContext(contextId: MusicContextId, fadeSec: number): void {
    if (!this.initialized || !this.ctx || !this.decks) return;

    const resolved = this.resolveContextFile(contextId);
    const activeDeck = this.decks[this.activeDeckIndex];
    const now = this.ctx.currentTime;

    this.updateThemeFilter();

    // If the resolved audio file is ALREADY spinning on the active deck, just adjust its level smoothly (zero glitch!)
    if (activeDeck.source && activeDeck.filename === resolved.filename) {
      this.rampGainEqualPower(activeDeck.gain, resolved.volume, Math.min(fadeSec, 0.8), now);
      return;
    }

    const startDeckWithBuffer = (buf: AudioBuffer) => {
      if (!this.ctx || !this.decks) return;
      // Ensure context hasn't changed while decoding
      if (this.currentContext !== contextId) return;

      const curDeck = this.decks[this.activeDeckIndex];
      const nextIdx: 0 | 1 = this.activeDeckIndex === 0 ? 1 : 0;
      const nextDeck = this.decks[nextIdx];

      this.stopDeckSource(nextDeck);
      this.stopOfflineFallbackPad();

      const src = this.ctx.createBufferSource();
      src.buffer = buf;
      src.loop = true;
      src.loopStart = 0;
      src.loopEnd = buf.duration;
      src.connect(nextDeck.gain);

      const tNow = this.ctx.currentTime;
      nextDeck.gain.gain.cancelScheduledValues(tNow);
      nextDeck.gain.gain.setValueAtTime(0.0001, tNow);
      src.start(0);
      nextDeck.source = src;
      nextDeck.filename = resolved.filename;

      this.rampGainEqualPower(nextDeck.gain, resolved.volume, fadeSec, tNow);
      this.rampGainEqualPower(curDeck.gain, 0.0, fadeSec, tNow);

      // Cleanly retire old deck after crossfade completes
      const retiringDeck = curDeck;
      if (retiringDeck.stopTimerId !== null && typeof window !== 'undefined') {
        window.clearTimeout(retiringDeck.stopTimerId);
      }
      if (typeof window !== 'undefined') {
        retiringDeck.stopTimerId = window.setTimeout(() => {
          retiringDeck.stopTimerId = null;
          if (this.decks && this.decks[this.activeDeckIndex] !== retiringDeck) {
            this.stopDeckSource(retiringDeck);
          }
        }, Math.round((fadeSec + 0.18) * 1000));
      }

      this.activeDeckIndex = nextIdx;
    };

    const cached = this.fileBuffers.get(resolved.filename);
    if (cached) {
      startDeckWithBuffer(cached);
      return;
    }

    void this.loadAudioFile(resolved.filename).then((buf) => {
      if (buf) {
        startDeckWithBuffer(buf);
      } else if (resolved.filename !== this.manifest.defaultFallback) {
        void this.loadAudioFile(this.manifest.defaultFallback).then((fallbackBuf) => {
          if (fallbackBuf) startDeckWithBuffer(fallbackBuf);
        });
      }
    });
  }

  private startOfflineFallbackPad(): void {
    if (!this.ctx || !this.decks || this.fallbackActive) return;
    this.fallbackActive = true;

    const now = this.ctx.currentTime;
    const freqs = [73.42, 110.0, 146.83];
    const lp = this.ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 420;
    lp.connect(this.decks[0].gain);

    freqs.forEach((f, idx) => {
      const osc = this.ctx!.createOscillator();
      osc.type = idx === 0 ? 'sine' : 'triangle';
      osc.frequency.setValueAtTime(f, now);
      const g = this.ctx!.createGain();
      g.gain.value = idx === 0 ? 0.14 : 0.07;
      osc.connect(g);
      g.connect(lp);
      osc.start(now);
      this.fallbackOscs.push(osc);
    });

    this.rampGainEqualPower(this.decks[0].gain, 0.75, 1.2, now);
  }

  private stopOfflineFallbackPad(): void {
    if (!this.fallbackActive) return;
    this.fallbackActive = false;
    this.fallbackOscs.forEach((osc) => {
      try {
        osc.stop();
        osc.disconnect();
      } catch {
        // ignore
      }
    });
    this.fallbackOscs = [];
  }

  private duckMusicTemporarily(duckLinear: number, holdSec: number, releaseSec = 0.55): void {
    if (!this.ctx || !this.musicDuckGain) return;
    const now = this.ctx.currentTime;
    const g = this.musicDuckGain.gain;
    const cur = clamp(g.value, 0.2, 1.0);
    g.cancelScheduledValues(now);
    g.setValueAtTime(cur, now);
    g.linearRampToValueAtTime(clamp(duckLinear, 0.35, 1.0), now + 0.06);
    g.setValueAtTime(clamp(duckLinear, 0.35, 1.0), now + holdSec);
    g.linearRampToValueAtTime(1.0, now + holdSec + releaseSec);
  }

  /**
   * V14 Dual-Deck Regional & Combat Context Switcher.
   * Reads `public/audio/tracks.json` with zero 404s and smooth equal-power crossfading.
   */
  public setMusicContext(contextId: MusicContextId): void {
    if (
      contextId !== 'menu' &&
      contextId !== 'battle' &&
      contextId !== 'boss_phase2'
    ) {
      this.lastExplorationContext = contextId;
    }

    const prev = this.currentContext;
    this.currentContext = contextId;
    this.currentTheme =
      contextId === 'menu'
        ? 'menu'
        : contextId === 'battle'
          ? 'battle'
          : contextId === 'boss_phase2'
            ? 'boss_phase2'
            : 'exploration';

    if (!this.initialized || !this.ctx || !this.decks) {
      return;
    }
    if (this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }

    if (prev === contextId) {
      this.updateThemeFilter();
      return;
    }

    const fadeSec =
      contextId === 'boss_phase2' ? BOSS_PHASE2_CROSSFADE_SEC : CROSSFADE_SEC;
    this.transitionToContext(contextId, fadeSec);
  }

  public getMusicContext(): MusicContextId {
    return this.currentContext;
  }

  /**
   * Backwards-compatible theme setter delegating cleanly to `setMusicContext`.
   */
  public setTheme(theme: MusicTheme): void {
    this.currentTheme = theme;
    if (theme === 'menu') {
      this.setMusicContext('menu');
    } else if (theme === 'battle') {
      this.setMusicContext('battle');
    } else if (theme === 'boss_phase2') {
      this.setMusicContext('boss_phase2');
    } else {
      this.setMusicContext(this.lastExplorationContext || 'cove');
    }
  }

  public onBossPhaseTwo(): void {
    if (!this.initialized) this.init();
    this.setMusicContext('boss_phase2');
    this.playBronzeBellBurst();
  }

  private playBronzeBellBurst(): void {
    if (!this.ctx || !this.cueDryGain || !this.cueWetGain) return;
    if (this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }

    const now = this.ctx.currentTime;
    this.duckMusicTemporarily(0.68, 1.1, 0.65);

    const sub = this.ctx.createOscillator();
    sub.type = 'sine';
    sub.frequency.setValueAtTime(86, now);
    sub.frequency.exponentialRampToValueAtTime(36.71, now + 0.55);

    const subGain = this.ctx.createGain();
    subGain.gain.setValueAtTime(0.0001, now);
    subGain.gain.linearRampToValueAtTime(0.46, now + 0.018);
    subGain.gain.exponentialRampToValueAtTime(0.0001, now + 1.8);

    sub.connect(subGain);
    subGain.connect(this.cueDryGain);
    subGain.connect(this.cueWetGain);
    sub.start(now);
    sub.stop(now + 1.9);

    const bellBase = 146.83;
    const bellBus = this.ctx.createGain();
    bellBus.gain.value = 0.58;
    const lp = this.ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 2800;

    bellBus.connect(lp);
    lp.connect(this.cueDryGain);
    lp.connect(this.cueWetGain);

    BRONZE_TOLL_PARTIALS.forEach(([ratio, relAmp, decay], idx) => {
      const freq = bellBase * ratio;
      const osc = this.ctx!.createOscillator();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, now);

      const g = this.ctx!.createGain();
      g.gain.setValueAtTime(0.0001, now);
      g.gain.linearRampToValueAtTime(relAmp, now + 0.012);
      g.gain.exponentialRampToValueAtTime(0.0001, now + decay);

      osc.connect(g);
      g.connect(bellBus);
      osc.start(now);
      osc.stop(now + decay + 0.06);

      if (idx === 1 || idx === 2) {
        const twin = this.ctx!.createOscillator();
        twin.type = 'sine';
        twin.frequency.setValueAtTime(freq + (idx === 1 ? 0.8 : 1.35), now);
        const tg = this.ctx!.createGain();
        tg.gain.setValueAtTime(0.0001, now);
        tg.gain.linearRampToValueAtTime(relAmp * 0.65, now + 0.016);
        tg.gain.exponentialRampToValueAtTime(0.0001, now + decay * 0.92);
        twin.connect(tg);
        tg.connect(bellBus);
        twin.start(now);
        twin.stop(now + decay + 0.06);
      }
    });
  }

  public setVolume(vol: number): void {
    this.volume = clamp(vol, 0, 1);
    if (!this.ctx || !this.masterGain) return;
    const now = this.ctx.currentTime;
    this.masterGain.gain.cancelScheduledValues(now);
    this.masterGain.gain.setTargetAtTime(this.muted ? 0 : this.volume, now, 0.08);
  }

  public setMuted(muted: boolean): void {
    this.muted = muted;
    if (!this.ctx || !this.masterGain) return;
    const now = this.ctx.currentTime;
    this.masterGain.gain.cancelScheduledValues(now);
    this.masterGain.gain.setTargetAtTime(muted ? 0 : this.volume, now, 0.1);
  }

  private playDecodedStinger(key: StingerKey, gainScale = 1.0): boolean {
    if (!this.initialized) this.init();
    if (!this.ctx || !this.stingerGain) return false;
    if (this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }

    const buf = this.stingerBuffers.get(key);
    if (!buf) return false;

    const src = this.ctx.createBufferSource();
    src.buffer = buf;

    const gain = this.ctx.createGain();
    gain.gain.value = gainScale;

    src.connect(gain);
    gain.connect(this.stingerGain);
    src.start(this.ctx.currentTime);
    return true;
  }

  public playCounterSwell(): void {
    if (!this.initialized) this.init();
    if (!this.ctx) return;

    this.duckMusicTemporarily(0.63, 1.55, 0.45);

    if (this.playDecodedStinger('counter', 1.08)) return;

    this.playFallbackChord([38, 50, 57, 65, 74], 1.4, 0.34);
  }

  public playMenhirStinger(): void {
    if (!this.initialized) this.init();
    if (!this.ctx) return;

    this.duckMusicTemporarily(0.55, 2.8, 0.9);
    if (this.playDecodedStinger('menhir', 1.0)) return;

    this.playFallbackChord([38, 45, 50, 53, 62], 2.2, 0.28);
  }

  public playVictoryStinger(): void {
    if (!this.initialized) this.init();
    if (!this.ctx) return;

    this.duckMusicTemporarily(0.5, 3.0, 1.0);
    if (this.playDecodedStinger('victory', 1.02)) return;

    this.playFallbackChord([50, 57, 62, 66, 74], 2.4, 0.26);
  }

  private playFallbackChord(midis: number[], dur: number, vol: number): void {
    if (!this.ctx || !this.cueDryGain || !this.cueWetGain) return;
    const now = this.ctx.currentTime;
    midis.forEach((midi, idx) => {
      const osc = this.ctx!.createOscillator();
      osc.type = idx === 0 ? 'sine' : 'triangle';
      osc.frequency.setValueAtTime(midiToHz(midi), now);

      const g = this.ctx!.createGain();
      g.gain.setValueAtTime(0.0001, now);
      g.gain.linearRampToValueAtTime(vol / Math.sqrt(midis.length), now + 0.08);
      g.gain.exponentialRampToValueAtTime(0.0001, now + dur);

      osc.connect(g);
      g.connect(this.cueDryGain!);
      g.connect(this.cueWetGain!);
      osc.start(now);
      osc.stop(now + dur + 0.04);
    });
  }

  public playTelegraphPing(beatIndex: number): void {
    if (!this.initialized) this.init();
    if (!this.ctx || !this.cueDryGain || !this.cueWetGain) return;
    if (this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }

    const now = this.ctx.currentTime;
    const pingMidis = [81, 86, 88, 89];
    const midi = pingMidis[Math.abs(beatIndex) % pingMidis.length];
    const freq = midiToHz(midi);

    const swell = this.ctx.createOscillator();
    swell.type = 'sine';
    swell.frequency.setValueAtTime(freq * 0.494, now);
    swell.frequency.exponentialRampToValueAtTime(freq * 0.5, now + 0.095);

    const sGain = this.ctx.createGain();
    sGain.gain.setValueAtTime(0.0001, now);
    sGain.gain.exponentialRampToValueAtTime(0.2, now + 0.095);
    sGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.22);

    swell.connect(sGain);
    sGain.connect(this.cueDryGain);
    sGain.connect(this.cueWetGain);
    swell.start(now);
    swell.stop(now + 0.25);

    const hitTime = now + 0.08;
    const partials: ReadonlyArray<readonly [number, number, number]> = [
      [1.0, 0.34, 0.48],
      [1.506, 0.14, 0.3],
      [2.0, 0.14, 0.26],
      [2.514, 0.06, 0.16],
    ];

    partials.forEach(([ratio, peak, decay]) => {
      const osc = this.ctx!.createOscillator();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq * ratio, hitTime);

      const g = this.ctx!.createGain();
      g.gain.setValueAtTime(0.0001, hitTime);
      g.gain.linearRampToValueAtTime(peak, hitTime + 0.004);
      g.gain.exponentialRampToValueAtTime(0.0001, hitTime + decay);

      osc.connect(g);
      g.connect(this.cueDryGain!);
      g.connect(this.cueWetGain!);
      osc.start(hitTime);
      osc.stop(hitTime + decay + 0.03);
    });
  }

  public playQteTimingHit(perfect: boolean): void {
    if (!this.initialized) this.init();
    if (!this.ctx || !this.cueDryGain || !this.cueWetGain) return;
    if (this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }

    const now = this.ctx.currentTime;

    if (perfect) {
      const notes = [74, 81, 90];
      notes.forEach((midi, idx) => {
        const t = now + idx * 0.022;
        const f = midiToHz(midi);

        const osc = this.ctx!.createOscillator();
        osc.type = idx === 0 ? 'triangle' : 'sine';
        osc.frequency.setValueAtTime(f, t);

        const g = this.ctx!.createGain();
        g.gain.setValueAtTime(0.0001, t);
        g.gain.linearRampToValueAtTime(idx === 0 ? 0.28 : 0.17, t + 0.006);
        g.gain.exponentialRampToValueAtTime(0.0001, t + 0.72);

        osc.connect(g);
        g.connect(this.cueDryGain!);
        g.connect(this.cueWetGain!);
        osc.start(t);
        osc.stop(t + 0.76);
      });
    } else {
      const osc = this.ctx.createOscillator();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(118, now);
      osc.frequency.exponentialRampToValueAtTime(52, now + 0.15);

      const g = this.ctx.createGain();
      g.gain.setValueAtTime(0.0001, now);
      g.gain.linearRampToValueAtTime(0.32, now + 0.008);
      g.gain.exponentialRampToValueAtTime(0.0001, now + 0.2);

      osc.connect(g);
      g.connect(this.cueDryGain);
      osc.start(now);
      osc.stop(now + 0.22);
    }
  }
}

export const musicEngine = new MusicEngine();
