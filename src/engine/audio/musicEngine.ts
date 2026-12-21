import { eventBus } from '../../state/eventBus';
import { useGameStore } from '../../state/gameStore';

export type MusicTheme = 'menu' | 'exploration' | 'battle' | 'boss_phase2';

type TrackKey = 'exploration' | 'battle' | 'boss_phase2' | 'counter' | 'menhir' | 'victory';
type LoopTrackKey = 'exploration' | 'battle' | 'boss_phase2';

const TRACK_FILES: Record<TrackKey, string> = {
  exploration: 'theme_exploration.mp3',
  battle: 'theme_battle.mp3',
  boss_phase2: 'theme_boss_phase2.mp3',
  counter: 'stinger_parry_counter.mp3',
  menhir: 'stinger_menhir.mp3',
  victory: 'stinger_victory.mp3',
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

class MusicEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private themeFilter: BiquadFilterNode | null = null;
  private musicDuckGain: GainNode | null = null;
  private explorationGain: GainNode | null = null;
  private battleGain: GainNode | null = null;
  private bossPhase2Gain: GainNode | null = null;
  private stingerGain: GainNode | null = null;
  private cueDryGain: GainNode | null = null;
  private cueWetGain: GainNode | null = null;

  private buffers = new Map<TrackKey, AudioBuffer>();
  private loadingStarted = false;

  // Persistent sample-accurate looping studio sources (zero setInterval jitter!)
  private explorationSource: AudioBufferSourceNode | null = null;
  private battleSource: AudioBufferSourceNode | null = null;
  private bossPhase2Source: AudioBufferSourceNode | null = null;

  // Tiny emergency fallback drone ONLY if studio MP3 fetch fails completely offline
  private fallbackOscs: OscillatorNode[] = [];
  private fallbackActive = false;

  private currentTheme: MusicTheme = 'menu';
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
    this.dialogueMuffled = initial.mode === 'DIALOGUE';

    useGameStore.subscribe((state, prevState) => {
      if (state.mode !== prevState.mode) {
        const nextMuffled = state.mode === 'DIALOGUE';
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
      this.loadAllStudioTracks();
    }

    if (this.ctx && this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
  }

  private buildAudioGraph(ctx: AudioContext): void {
    // Master output volume & mute bus
    this.masterGain = ctx.createGain();
    this.masterGain.gain.value = this.muted ? 0 : this.volume;
    this.masterGain.connect(ctx.destination);

    // Subtle warm lowpass filter: gently muffled (~1800 Hz) in menu/DIALOGUE, wide open (18000 Hz) in exploration/battle
    this.themeFilter = ctx.createBiquadFilter();
    this.themeFilter.type = 'lowpass';
    this.themeFilter.frequency.value = this.isMuffled() ? 1800 : 18000;
    this.themeFilter.Q.value = 0.65;
    this.themeFilter.connect(this.masterGain);

    // Momentary stinger ducking stage (ducks background loop smoothly during brass/bell/victory stingers)
    this.musicDuckGain = ctx.createGain();
    this.musicDuckGain.gain.value = 1.0;
    this.musicDuckGain.connect(this.themeFilter);

    // Independent equal-power theme gains
    this.explorationGain = ctx.createGain();
    this.explorationGain.gain.value = 0;
    this.explorationGain.connect(this.musicDuckGain);

    this.battleGain = ctx.createGain();
    this.battleGain.gain.value = 0;
    this.battleGain.connect(this.musicDuckGain);

    this.bossPhase2Gain = ctx.createGain();
    this.bossPhase2Gain.gain.value = 0;
    this.bossPhase2Gain.connect(this.musicDuckGain);

    // Dedicated full-bandwidth studio stinger bus (bypasses themeFilter & musicDuckGain!)
    this.stingerGain = ctx.createGain();
    this.stingerGain.gain.value = 1.05;
    this.stingerGain.connect(this.masterGain);

    // Crisp Web Audio combat cue bus (telegraph pings, QTE chimes & Boss Phase II bell toll) w/ dark chapel reverb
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

  private loadAllStudioTracks(): void {
    if (this.loadingStarted || !this.ctx) return;
    this.loadingStarted = true;

    const keys: TrackKey[] = ['exploration', 'battle', 'boss_phase2', 'counter', 'menhir', 'victory'];
    let failedThemes = 0;

    keys.forEach((key) => {
      const url = this.resolveAudioUrl(TRACK_FILES[key]);
      this.fetchAndDecode(url)
        .then((buf) => {
          if (!buf || !this.ctx) {
            if (key === 'exploration' || key === 'battle') {
              failedThemes++;
              if (failedThemes >= 2) this.startOfflineFallbackPad();
            }
            return;
          }

          this.buffers.set(key, buf);

          if (key === 'exploration' || key === 'battle' || key === 'boss_phase2') {
            this.stopOfflineFallbackPad();
            this.startPersistentLoop(key, buf);
          }
        })
        .catch(() => {
          if (key === 'exploration' || key === 'battle') {
            failedThemes++;
            if (failedThemes >= 2) this.startOfflineFallbackPad();
          }
        });
    });
  }

  private async fetchAndDecode(url: string): Promise<AudioBuffer | null> {
    if (!this.ctx) return null;
    try {
      const resp = await fetch(url);
      if (!resp.ok) return null;
      const arrayBuf = await resp.arrayBuffer();
      if (!this.ctx || arrayBuf.byteLength === 0) return null;
      return await this.ctx.decodeAudioData(arrayBuf.slice(0));
    } catch {
      return null;
    }
  }

  private startPersistentLoop(kind: LoopTrackKey, buffer: AudioBuffer): void {
    if (!this.ctx || !this.explorationGain || !this.battleGain || !this.bossPhase2Gain) return;

    const targetGainNode =
      kind === 'exploration'
        ? this.explorationGain
        : kind === 'battle'
          ? this.battleGain
          : this.bossPhase2Gain;

    const isWanted =
      kind === 'boss_phase2'
        ? this.currentTheme === 'boss_phase2'
        : kind === 'battle'
          ? this.currentTheme === 'battle' ||
            (this.currentTheme === 'boss_phase2' && !this.bossPhase2Source)
          : this.currentTheme === 'menu' || this.currentTheme === 'exploration';

    // Stop any previous source if reloaded
    const prevSource =
      kind === 'exploration'
        ? this.explorationSource
        : kind === 'battle'
          ? this.battleSource
          : this.bossPhase2Source;
    if (prevSource) {
      try {
        prevSource.stop();
        prevSource.disconnect();
      } catch {
        // ignore
      }
    }

    const src = this.ctx.createBufferSource();
    src.buffer = buffer;
    src.loop = true;
    src.loopStart = 0;
    src.loopEnd = buffer.duration;
    src.connect(targetGainNode);
    src.start(0);

    if (kind === 'exploration') {
      this.explorationSource = src;
    } else if (kind === 'battle') {
      this.battleSource = src;
    } else {
      this.bossPhase2Source = src;
    }

    // Smoothly bring in if this theme is currently active (and fade out battle if boss_phase2 just arrived)
    const now = this.ctx.currentTime;
    const targetLevel = isWanted ? (this.currentTheme === 'menu' ? 0.88 : 1.0) : 0.0;
    this.rampGainEqualPower(targetGainNode, targetLevel, isWanted ? BOSS_PHASE2_CROSSFADE_SEC : 0.25, now);

    if (kind === 'boss_phase2' && this.currentTheme === 'boss_phase2') {
      this.rampGainEqualPower(this.battleGain, 0.0, BOSS_PHASE2_CROSSFADE_SEC, now);
      this.rampGainEqualPower(this.explorationGain, 0.0, BOSS_PHASE2_CROSSFADE_SEC, now);
    }
  }

  private startOfflineFallbackPad(): void {
    if (!this.ctx || !this.explorationGain || this.fallbackActive) return;
    this.fallbackActive = true;

    const now = this.ctx.currentTime;
    const freqs = [73.42, 110.0, 146.83]; // Solemn D2 + A2 + D3 cathedral pad
    const lp = this.ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 420;
    lp.connect(this.explorationGain);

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

    this.rampGainEqualPower(this.explorationGain, 0.75, 1.2, now);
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

  private isMuffled(): boolean {
    return this.currentTheme === 'menu' || this.dialogueMuffled;
  }

  private updateThemeFilter(): void {
    if (!this.ctx || !this.themeFilter) return;
    const now = this.ctx.currentTime;
    const targetCutoff = this.isMuffled() ? 1800 : 18000;
    this.themeFilter.frequency.cancelScheduledValues(now);
    this.themeFilter.frequency.setTargetAtTime(targetCutoff, now, 0.35);
  }

  private rampGainEqualPower(gainNode: GainNode, target: number, durationSec: number, now: number): void {
    const dur = Math.max(0.05, durationSec);
    const startVal = clamp(gainNode.gain.value, 0, 1.2);
    const curve = createEqualPowerCurve(startVal, target);

    gainNode.gain.cancelScheduledValues(now);
    gainNode.gain.setValueAtTime(startVal, now);
    try {
      gainNode.gain.setValueCurveAtTime(curve, now + 0.005, dur);
    } catch {
      gainNode.gain.linearRampToValueAtTime(target, now + dur);
    }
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

  public setTheme(theme: MusicTheme): void {
    const prev = this.currentTheme;
    this.currentTheme = theme;

    if (
      !this.initialized ||
      !this.ctx ||
      !this.explorationGain ||
      !this.battleGain ||
      !this.bossPhase2Gain
    ) {
      return;
    }
    if (this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }

    this.updateThemeFilter();

    if (prev === theme) return;

    const now = this.ctx.currentTime;
    if (theme === 'boss_phase2') {
      // Dramatic 1.1s equal-power crossfade into Boss Phase II ("Le Glas d'Ys")
      if (this.bossPhase2Source) {
        this.rampGainEqualPower(this.bossPhase2Gain, 1.0, BOSS_PHASE2_CROSSFADE_SEC, now);
        this.rampGainEqualPower(this.battleGain, 0.0, BOSS_PHASE2_CROSSFADE_SEC, now);
        this.rampGainEqualPower(this.explorationGain, 0.0, BOSS_PHASE2_CROSSFADE_SEC, now);
      } else {
        // Keep battle music active if boss_phase2 MP3 is still decoding
        this.rampGainEqualPower(this.battleGain, 1.0, BOSS_PHASE2_CROSSFADE_SEC, now);
        this.rampGainEqualPower(this.explorationGain, 0.0, BOSS_PHASE2_CROSSFADE_SEC, now);
      }
    } else if (theme === 'battle') {
      // Smooth 1.6s equal-power crossfade into studio Battle theme
      this.rampGainEqualPower(this.battleGain, 1.0, CROSSFADE_SEC, now);
      this.rampGainEqualPower(this.explorationGain, 0.0, CROSSFADE_SEC, now);
      this.rampGainEqualPower(this.bossPhase2Gain, 0.0, CROSSFADE_SEC, now);
    } else {
      // Smooth 1.6s equal-power crossfade into studio Exploration / Menu theme
      const expLevel = theme === 'menu' ? 0.88 : 1.0;
      this.rampGainEqualPower(this.explorationGain, expLevel, CROSSFADE_SEC, now);
      this.rampGainEqualPower(this.battleGain, 0.0, CROSSFADE_SEC, now);
      this.rampGainEqualPower(this.bossPhase2Gain, 0.0, CROSSFADE_SEC, now);
    }
  }

  /**
   * Dramatic Boss Phase II transition: immediately crossfades (1.1s) into `theme_boss_phase2.mp3`
   * and tolls a colossal resonant Bronze Abbey Bell burst ("Le Glas d'Ys")!
   */
  public onBossPhaseTwo(): void {
    if (!this.initialized) this.init();
    this.setTheme('boss_phase2');
    this.playBronzeBellBurst();
  }

  private playBronzeBellBurst(): void {
    if (!this.ctx || !this.cueDryGain || !this.cueWetGain) return;
    if (this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }

    const now = this.ctx.currentTime;
    this.duckMusicTemporarily(0.68, 1.1, 0.65);

    // Colossal sub-octave bronze body impact (D2 -> D1 drop)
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

    // Deep tolling bronze cathedral bell (D3 = 146.83 Hz) with beating prime/tierce partials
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

  // ============================================================================
  // STUDIO ORCHESTRAL STINGERS & CRISP WEB AUDIO COMBAT CUES
  // ============================================================================

  private playDecodedStinger(key: 'counter' | 'menhir' | 'victory', gainScale = 1.0): boolean {
    if (!this.initialized) this.init();
    if (!this.ctx || !this.stingerGain) return false;
    if (this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }

    const buf = this.buffers.get(key);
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

  /**
   * Plays `stinger_parry_counter.mp3` (brass/choir/timpani/bell hit) with momentary -4 dB music ducking (1.8s).
   */
  public playCounterSwell(): void {
    if (!this.initialized) this.init();
    if (!this.ctx) return;

    // -4 dB momentary duck (~0.63 linear) for 1.8s so the orchestral counter blast punches through
    this.duckMusicTemporarily(0.63, 1.55, 0.45);

    if (this.playDecodedStinger('counter', 1.08)) return;

    // Lightweight acoustic fallback only if MP3 is still decoding
    this.playFallbackChord([38, 50, 57, 65, 74], 1.4, 0.34);
  }

  /**
   * Plays `stinger_menhir.mp3` (solemn organ/bell/choir menhir awakening chord).
   */
  public playMenhirStinger(): void {
    if (!this.initialized) this.init();
    if (!this.ctx) return;

    this.duckMusicTemporarily(0.55, 2.8, 0.9);
    if (this.playDecodedStinger('menhir', 1.0)) return;

    this.playFallbackChord([38, 45, 50, 53, 62], 2.2, 0.28);
  }

  /**
   * Plays `stinger_victory.mp3` (bittersweet D-minor -> Picardie D-major cello/choir/harp resolution).
   */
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

  /**
   * Unmistakable crystalline dark harp/bell telegraph cue with subtle reverse-swell feel
   * so players can parry enemy strikes purely by ear!
   */
  public playTelegraphPing(beatIndex: number): void {
    if (!this.initialized) this.init();
    if (!this.ctx || !this.cueDryGain || !this.cueWetGain) return;
    if (this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }

    const now = this.ctx.currentTime;
    const pingMidis = [81, 86, 88, 89]; // A5 -> D6 -> E6 -> F6
    const midi = pingMidis[Math.abs(beatIndex) % pingMidis.length];
    const freq = midiToHz(midi);

    // 1. Eerie 95ms reverse-swell spectral harmonic breath leading into the ping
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

    // 2. Crisp dark bronze-harp harmonic bell ping right at peak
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

  /**
   * Resonant golden dark-harp/bell chime (perfect) vs muted low felt thud (missed) on Attack QTE.
   */
  public playQteTimingHit(perfect: boolean): void {
    if (!this.initialized) this.init();
    if (!this.ctx || !this.cueDryGain || !this.cueWetGain) return;
    if (this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }

    const now = this.ctx.currentTime;

    if (perfect) {
      // Golden D-major Picardy bell-harp chime (D5, A5, F#6)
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
      // Soft muted low drum/felt thud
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
