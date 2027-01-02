// ============================================================================
// PENN-AR-BED — AUDIO CONTEXT & BUS ROUTING LAYER
// Manages Web Audio AudioContext lifecycle (lazy init, gesture unlock,
// suspend/resume, graceful headless/Node no-op), master + 4 dedicated buses
// (music, ambient, sfx, voices), cliffside convolution reverb send, and
// shared noise buffers / oscillator utilities.
// ============================================================================

export type AudioBusId = 'master' | 'music' | 'ambient' | 'sfx' | 'voices';

export const PENTATONIC_FREQS: readonly number[] = [
  293.66, // D4
  329.63, // E4
  392.0, // G4
  440.0, // A4
  493.88, // B4
  587.33, // D5
];

// Authentic inharmonic bronze bell partial ratios for Menhir awakening & cathedral tolls
export const BRONZE_BELL_PARTIALS: ReadonlyArray<readonly [number, number, number]> = [
  [0.5, 0.36, 4.4],
  [1.0, 0.34, 3.8],
  [1.183, 0.24, 3.1],
  [1.506, 0.16, 2.5],
  [2.0, 0.18, 2.1],
  [2.514, 0.09, 1.5],
];

export function clamp01(v: number): number {
  return Math.max(0, Math.min(1, v));
}

const MASTER_HEADROOM = 0.86;
const AMBIENT_BASE_EXPLORE = 0.48;
const AMBIENT_BASE_BATTLE = 0.28;
const SFX_BASE_GAIN = 0.96;
const VOICES_BASE_GAIN = 0.92;
const MUSIC_BASE_GAIN = 1.0;

export interface ToneEnvelopeOptions {
  type?: OscillatorType;
  freq: number;
  endFreq?: number;
  startTime: number;
  attack?: number;
  decay: number;
  peakGain: number;
  bus?: AudioBusId;
  reverb?: boolean;
  detune?: number;
  stopPadding?: number;
}

export class AudioContextBus {
  private ctx: AudioContext | null = null;
  private buses: Record<AudioBusId, GainNode | null> = {
    master: null,
    music: null,
    ambient: null,
    sfx: null,
    voices: null,
  };
  private busVolumes: Record<AudioBusId, number> = {
    master: 0.75,
    music: 1.0,
    ambient: 1.0,
    sfx: 1.0,
    voices: 1.0,
  };
  private busMuted: Record<AudioBusId, boolean> = {
    master: false,
    music: false,
    ambient: false,
    sfx: false,
    voices: false,
  };

  private sfxReverbSend: GainNode | null = null;
  private noiseBuffer: AudioBuffer | null = null;
  private pinkNoiseBuffer: AudioBuffer | null = null;
  private inBattle = false;
  private initialized = false;
  private gestureBound = false;
  private initCallbacks = new Set<(ctx: AudioContext) => void>();

  /**
   * Registers passive pointerdown / keydown listeners to unlock Web Audio on first user gesture.
   * Safe no-op in headless/Node environments.
   */
  public bindGestureUnlock(): void {
    if (typeof window === 'undefined' || this.gestureBound) return;
    this.gestureBound = true;

    const unlock = () => {
      this.init();
      window.removeEventListener('pointerdown', unlock);
      window.removeEventListener('keydown', unlock);
    };
    window.addEventListener('pointerdown', unlock, { passive: true });
    window.addEventListener('keydown', unlock, { passive: true });
  }

  /**
   * Registers a callback invoked once the AudioContext and buses have been initialized.
   * If already initialized, invokes immediately.
   */
  public onInitialized(cb: (ctx: AudioContext) => void): () => void {
    if (this.initialized && this.ctx) {
      cb(this.ctx);
      return () => {};
    }
    this.initCallbacks.add(cb);
    return () => {
      this.initCallbacks.delete(cb);
    };
  }

  /**
   * Lazily constructs AudioContext, bus routing graph, convolution reverb, and noise buffers.
   * Safe no-op when running in Node/SSR/headless environments without Web Audio.
   */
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

      const masterGain = this.ctx.createGain();
      masterGain.gain.value = this.computeBusGainValue('master');
      masterGain.connect(this.ctx.destination);
      this.buses.master = masterGain;

      const musicGain = this.ctx.createGain();
      musicGain.gain.value = this.computeBusGainValue('music');
      musicGain.connect(masterGain);
      this.buses.music = musicGain;

      const ambientGain = this.ctx.createGain();
      ambientGain.gain.value = this.computeBusGainValue('ambient');
      ambientGain.connect(masterGain);
      this.buses.ambient = ambientGain;

      const sfxGain = this.ctx.createGain();
      sfxGain.gain.value = this.computeBusGainValue('sfx');
      sfxGain.connect(masterGain);
      this.buses.sfx = sfxGain;

      const voicesGain = this.ctx.createGain();
      voicesGain.gain.value = this.computeBusGainValue('voices');
      voicesGain.connect(masterGain);
      this.buses.voices = voicesGain;

      // Dark cliffside convolution reverb for steel parries, slow-mo impacts, abbey bells & runic spells
      const reverbSend = this.ctx.createGain();
      reverbSend.gain.value = 0.55;
      const sfxConvolver = this.ctx.createConvolver();
      sfxConvolver.buffer = this.createDarkCoveReverbIR(this.ctx, 2.2);
      const revLp = this.ctx.createBiquadFilter();
      revLp.type = 'lowpass';
      revLp.frequency.value = 2200;
      reverbSend.connect(sfxConvolver);
      sfxConvolver.connect(revLp);
      revLp.connect(masterGain);
      this.sfxReverbSend = reverbSend;

      this.noiseBuffer = this.createWhiteNoiseBuffer(this.ctx, 3.0);
      this.pinkNoiseBuffer = this.createPinkNoiseBuffer(this.ctx, 5.0);

      this.initialized = true;

      const ctx = this.ctx;
      this.initCallbacks.forEach((cb) => cb(ctx));
      this.initCallbacks.clear();
    }

    if (this.ctx && this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
  }

  public ensureReady(): AudioContext | null {
    if (!this.initialized) this.init();
    if (!this.ctx || !this.buses.sfx) return null;
    if (this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    return this.ctx;
  }

  public async suspend(): Promise<void> {
    if (!this.ctx || this.ctx.state === 'closed') return;
    try {
      await this.ctx.suspend();
    } catch {
      // Ignore suspend errors on locked contexts
    }
  }

  public async resume(): Promise<void> {
    if (!this.ctx || this.ctx.state === 'closed') return;
    try {
      await this.ctx.resume();
    } catch {
      // Ignore resume errors before user gesture
    }
  }

  public isInitialized(): boolean {
    return this.initialized;
  }

  public getContext(): AudioContext | null {
    return this.ctx;
  }

  public getBusGain(bus: AudioBusId): GainNode | null {
    return this.buses[bus];
  }

  public getSfxReverbSend(): GainNode | null {
    return this.sfxReverbSend;
  }

  public getWhiteNoiseBuffer(): AudioBuffer | null {
    return this.noiseBuffer;
  }

  public getPinkNoiseBuffer(): AudioBuffer | null {
    return this.pinkNoiseBuffer;
  }

  public isMuted(): boolean {
    return this.busMuted.master;
  }

  public isBusMuted(bus: AudioBusId): boolean {
    return this.busMuted[bus];
  }

  public getMasterVolume(): number {
    return this.busVolumes.master;
  }

  public getBusVolume(bus: AudioBusId): number {
    return this.busVolumes[bus];
  }

  public isInBattle(): boolean {
    return this.inBattle;
  }

  public setMasterVolume(vol: number): void {
    this.setBusVolume('master', vol, 0.08);
  }

  public setMasterMuted(muted: boolean): void {
    this.setBusMuted('master', muted, 0.12);
  }

  public setBusVolume(bus: AudioBusId, vol: number, rampSec = 0.08): void {
    this.busVolumes[bus] = clamp01(vol);
    this.applyBusGain(bus, rampSec);
  }

  public setBusMuted(bus: AudioBusId, muted: boolean, rampSec = 0.12): void {
    this.busMuted[bus] = Boolean(muted);
    this.applyBusGain(bus, rampSec);
  }

  public setBattleAmbientDuck(inBattle: boolean): void {
    this.inBattle = inBattle;
    this.applyBusGain('ambient', 0.45);
  }

  private computeBusGainValue(bus: AudioBusId): number {
    if (this.busMuted[bus]) return 0;
    const vol = this.busVolumes[bus];
    switch (bus) {
      case 'master':
        return vol * MASTER_HEADROOM;
      case 'music':
        return vol * MUSIC_BASE_GAIN;
      case 'ambient':
        return vol * (this.inBattle ? AMBIENT_BASE_BATTLE : AMBIENT_BASE_EXPLORE);
      case 'sfx':
        return vol * SFX_BASE_GAIN;
      case 'voices':
        return vol * VOICES_BASE_GAIN;
    }
  }

  private applyBusGain(bus: AudioBusId, rampSec: number): void {
    const node = this.buses[bus];
    if (!this.ctx || !node) return;
    const now = this.ctx.currentTime;
    node.gain.cancelScheduledValues(now);
    node.gain.setTargetAtTime(this.computeBusGainValue(bus), now, rampSec);
  }

  /**
   * Connects an audio node to the target bus and optionally sends to the cliffside reverb.
   */
  public connectToBus(node: AudioNode, bus: AudioBusId = 'sfx', sendReverb = false): void {
    const dest = this.buses[bus];
    if (!dest) return;
    node.connect(dest);
    if (sendReverb && this.sfxReverbSend) {
      node.connect(this.sfxReverbSend);
    }
  }

  /**
   * Utility helper for concise tonal oscillator synthesis with exponential decay.
   */
  public playTone(opts: ToneEnvelopeOptions): OscillatorNode | null {
    const ctx = this.ensureReady();
    const busId = opts.bus ?? 'sfx';
    const dest = this.buses[busId];
    if (!ctx || !dest) return null;

    const osc = ctx.createOscillator();
    osc.type = opts.type ?? 'sine';
    osc.frequency.setValueAtTime(opts.freq, opts.startTime);
    if (opts.endFreq !== undefined) {
      osc.frequency.exponentialRampToValueAtTime(
        Math.max(1, opts.endFreq),
        opts.startTime + opts.decay
      );
    }
    if (opts.detune !== undefined) {
      osc.detune.setValueAtTime(opts.detune, opts.startTime);
    }

    const attack = opts.attack ?? 0.014;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0005, opts.startTime);
    g.gain.linearRampToValueAtTime(opts.peakGain, opts.startTime + attack);
    g.gain.exponentialRampToValueAtTime(0.0005, opts.startTime + opts.decay);

    osc.connect(g);
    g.connect(dest);
    if (opts.reverb && this.sfxReverbSend) {
      g.connect(this.sfxReverbSend);
    }

    const pad = opts.stopPadding ?? 0.04;
    osc.start(opts.startTime);
    osc.stop(opts.startTime + opts.decay + pad);
    return osc;
  }

  /**
   * Creates a noise BufferSource from the shared white or pink noise buffer.
   */
  public createNoiseSource(kind: 'white' | 'pink' = 'pink', loop = false): AudioBufferSourceNode | null {
    if (!this.ctx) return null;
    const buffer = kind === 'pink' ? this.pinkNoiseBuffer : this.noiseBuffer;
    if (!buffer) return null;
    const src = this.ctx.createBufferSource();
    src.buffer = buffer;
    src.loop = loop;
    return src;
  }

  private createDarkCoveReverbIR(ctx: AudioContext, durationSec: number): AudioBuffer {
    const rate = ctx.sampleRate;
    const length = Math.floor(rate * durationSec);
    const buffer = ctx.createBuffer(2, length, rate);
    for (let ch = 0; ch < 2; ch++) {
      const data = buffer.getChannelData(ch);
      let lp = 0;
      for (let i = 0; i < length; i++) {
        const t = i / rate;
        const onset = Math.min(1, t / 0.018);
        const decay = Math.exp(-t * 1.9) * Math.pow(1 - t / durationSec, 1.8);
        const white = (Math.random() + Math.random() - 1) * 0.85;
        const alpha = 0.09 + 0.18 * Math.exp(-t * 1.6);
        lp += alpha * (white - lp);
        data[i] = lp * decay * onset * 0.8;
      }
    }
    return buffer;
  }

  private createWhiteNoiseBuffer(ctx: AudioContext, seconds: number): AudioBuffer {
    const length = Math.floor(ctx.sampleRate * seconds);
    const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < length; i++) {
      data[i] = Math.random() * 2 - 1;
    }
    return buffer;
  }

  private createPinkNoiseBuffer(ctx: AudioContext, seconds: number): AudioBuffer {
    const length = Math.floor(ctx.sampleRate * seconds);
    const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    let b0 = 0;
    let b1 = 0;
    let b2 = 0;
    let b3 = 0;
    let b4 = 0;
    let b5 = 0;
    let b6 = 0;
    for (let i = 0; i < length; i++) {
      const white = Math.random() * 2 - 1;
      b0 = 0.99886 * b0 + white * 0.0555179;
      b1 = 0.99332 * b1 + white * 0.0750759;
      b2 = 0.969 * b2 + white * 0.153852;
      b3 = 0.8665 * b3 + white * 0.3104856;
      b4 = 0.55 * b4 + white * 0.5329522;
      b5 = -0.7616 * b5 - white * 0.016898;
      data[i] = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + white * 0.5362) * 0.11;
      b6 = white * 0.115926;
    }
    return buffer;
  }
}
