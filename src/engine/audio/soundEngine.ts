import { eventBus } from '../../state/eventBus';
import { useGameStore } from '../../state/gameStore';
import { musicEngine } from './musicEngine';

const PENTATONIC_FREQS = [293.66, 329.63, 392.0, 440.0, 493.88, 587.33]; // D4 E4 G4 A4 B4 D5

// Authentic inharmonic bronze bell partial ratios for Menhir awakening & cathedral tolls
const BRONZE_BELL_PARTIALS: ReadonlyArray<readonly [number, number, number]> = [
  [0.5, 0.36, 4.4],
  [1.0, 0.34, 3.8],
  [1.183, 0.24, 3.1],
  [1.506, 0.16, 2.5],
  [2.0, 0.18, 2.1],
  [2.514, 0.09, 1.5],
];

class SoundEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private ambientGain: GainNode | null = null;
  private sfxGain: GainNode | null = null;
  private sfxReverbSend: GainNode | null = null;
  private noiseBuffer: AudioBuffer | null = null;
  private pinkNoiseBuffer: AudioBuffer | null = null;
  private thunderTimer: number | null = null;
  private muted = false;
  private volume = 0.75;
  private inBattle = false;
  private initialized = false;
  private listenersBound = false;

  constructor() {
    this.bindEventBus();
    this.bindStoreAndGestures();
  }

  private bindEventBus(): void {
    eventBus.on('RUNE_ACTIVATED', () => {
      this.playMenhirAwaken();
      musicEngine.playMenhirStinger();
    });
    eventBus.on('PERFECT_PARRY', () => this.playPerfectParry());
    eventBus.on('PLAYER_HIT', () => this.playHit());
    eventBus.on('SPELL_CAST', ({ classId }) => this.playSpell(classId));
    eventBus.on('ROW_STROKE', ({ quality }) => this.playOarSplash(quality));
    eventBus.on('WRAITH_BANISHED', () => this.playRuneChime(4, true));
    eventBus.on('OPEN_SEA_UNLOCKED', () => this.playMenhirAwaken());
    eventBus.on('OPEN_SEA_REACHED', () => this.playRuneChime(5, true));
    eventBus.on('BATTLE_STARTED', () => this.setBattleAmbientDuck(true));
    eventBus.on('BATTLE_ENDED', ({ victory }) => {
      this.setBattleAmbientDuck(false);
      if (victory) {
        musicEngine.playVictoryStinger();
      }
    });
    eventBus.on('BATTLE_DODGE', () => this.playDodge());
    eventBus.on('BATTLE_PARRY', ({ counterTriggered }) => {
      if (counterTriggered) this.playSwing(true);
    });
    eventBus.on('BATTLE_QTE_HIT', ({ perfect }) => {
      if (perfect) this.playUiClick();
    });
    eventBus.on('FOOTSTEP', ({ surface, sprint }) => this.playFootstep(surface, sprint));
    eventBus.on('RELIC_GRANTED', () => this.playArcaneDiscovery(true));
    eventBus.on('LORE_STELE_READ', () => this.playArcaneDiscovery(false));
  }

  private bindStoreAndGestures(): void {
    if (typeof window === 'undefined' || this.listenersBound) return;
    this.listenersBound = true;

    const initial = useGameStore.getState();
    this.muted = initial.audioMuted;
    this.volume = Math.max(0, Math.min(1, initial.sfxVolume));
    this.inBattle = initial.mode === 'BATTLE';

    useGameStore.subscribe((state, prevState) => {
      if (state.audioMuted !== prevState.audioMuted) {
        this.setMuted(state.audioMuted);
      }
      if (state.sfxVolume !== prevState.sfxVolume) {
        this.setVolume(state.sfxVolume);
      }
      if (state.mode !== prevState.mode) {
        this.setBattleAmbientDuck(state.mode === 'BATTLE');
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

      this.masterGain = this.ctx.createGain();
      this.masterGain.gain.value = this.muted ? 0 : this.volume * 0.86;
      this.masterGain.connect(this.ctx.destination);

      // Stormy Atlantic ambient bed carefully balanced so the studio orchestral soundtrack breathes with clarity
      this.ambientGain = this.ctx.createGain();
      this.ambientGain.gain.value = this.inBattle ? 0.28 : 0.48;
      this.ambientGain.connect(this.masterGain);

      this.sfxGain = this.ctx.createGain();
      this.sfxGain.gain.value = 0.96;
      this.sfxGain.connect(this.masterGain);

      // Dark cliffside convolution reverb for steel parries, slow-mo impacts, abbey bells & runic spells
      this.sfxReverbSend = this.ctx.createGain();
      this.sfxReverbSend.gain.value = 0.55;
      const sfxConvolver = this.ctx.createConvolver();
      sfxConvolver.buffer = this.createDarkCoveReverbIR(this.ctx, 2.2);
      const revLp = this.ctx.createBiquadFilter();
      revLp.type = 'lowpass';
      revLp.frequency.value = 2200;
      this.sfxReverbSend.connect(sfxConvolver);
      sfxConvolver.connect(revLp);
      revLp.connect(this.masterGain);

      this.noiseBuffer = this.createWhiteNoiseBuffer(this.ctx, 3.0);
      this.pinkNoiseBuffer = this.createPinkNoiseBuffer(this.ctx, 5.0);

      this.startAmbientLoops();
      this.scheduleDistantThunder();
      this.initialized = true;
    }

    if (this.ctx && this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
  }

  public setVolume(vol: number): void {
    this.volume = Math.max(0, Math.min(1, vol));
    if (!this.ctx || !this.masterGain) return;
    const now = this.ctx.currentTime;
    this.masterGain.gain.cancelScheduledValues(now);
    this.masterGain.gain.setTargetAtTime(this.muted ? 0 : this.volume * 0.86, now, 0.08);
  }

  public setMuted(muted: boolean): void {
    this.muted = muted;
    if (!this.ctx || !this.masterGain) return;
    const now = this.ctx.currentTime;
    this.masterGain.gain.cancelScheduledValues(now);
    this.masterGain.gain.setTargetAtTime(muted ? 0 : this.volume * 0.86, now, 0.12);
  }

  private setBattleAmbientDuck(inBattle: boolean): void {
    this.inBattle = inBattle;
    if (!this.ctx || !this.ambientGain) return;
    const now = this.ctx.currentTime;
    this.ambientGain.gain.cancelScheduledValues(now);
    this.ambientGain.gain.setTargetAtTime(inBattle ? 0.28 : 0.48, now, 0.45);
  }

  private ensureReady(): AudioContext | null {
    if (!this.initialized) this.init();
    if (!this.ctx || !this.sfxGain) return null;
    if (this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    return this.ctx;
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

  /**
   * Bleak North Atlantic Storm Soundscape:
   * 1. Heavy pelting Finistère rain (warm downpour + crisp mist hiss)
   * 2. Two resonant howling coastal gale wind gusts sweeping over the cliffs
   * 3. Deep crashing Atlantic surf swells (sub-rumble + frothy wave wash LFO)
   */
  private startAmbientLoops(): void {
    if (!this.ctx || !this.ambientGain || !this.pinkNoiseBuffer || !this.noiseBuffer) return;

    // 1A. Heavy pelting rain body (warm storm downpour)
    const rainBodySrc = this.ctx.createBufferSource();
    rainBodySrc.buffer = this.pinkNoiseBuffer;
    rainBodySrc.loop = true;

    const rainBodyFilter = this.ctx.createBiquadFilter();
    rainBodyFilter.type = 'bandpass';
    rainBodyFilter.frequency.value = 1750;
    rainBodyFilter.Q.value = 0.58;

    const rainBodyGain = this.ctx.createGain();
    rainBodyGain.gain.value = 0.068;

    rainBodySrc.connect(rainBodyFilter);
    rainBodyFilter.connect(rainBodyGain);
    rainBodyGain.connect(this.ambientGain);
    rainBodySrc.start();

    // 1B. Fine pelting raindrop hiss (high-frequency mist spray)
    const rainMistSrc = this.ctx.createBufferSource();
    rainMistSrc.buffer = this.pinkNoiseBuffer;
    rainMistSrc.loop = true;

    const rainMistFilter = this.ctx.createBiquadFilter();
    rainMistFilter.type = 'bandpass';
    rainMistFilter.frequency.value = 3900;
    rainMistFilter.Q.value = 0.9;

    const rainMistGain = this.ctx.createGain();
    rainMistGain.gain.value = 0.022;

    rainMistSrc.connect(rainMistFilter);
    rainMistFilter.connect(rainMistGain);
    rainMistGain.connect(this.ambientGain);
    rainMistSrc.start(0, 1.3);

    // 2A. Resonant Howling Coastal Gale #1 (low granite-cliff moan, 220-560 Hz)
    const gale1Src = this.ctx.createBufferSource();
    gale1Src.buffer = this.pinkNoiseBuffer;
    gale1Src.loop = true;

    const gale1Filter = this.ctx.createBiquadFilter();
    gale1Filter.type = 'bandpass';
    gale1Filter.frequency.value = 360;
    gale1Filter.Q.value = 3.8;

    const gale1Gain = this.ctx.createGain();
    gale1Gain.gain.value = 0.048;

    const gale1FreqLfo = this.ctx.createOscillator();
    gale1FreqLfo.type = 'sine';
    gale1FreqLfo.frequency.value = 0.085;
    const gale1FreqDepth = this.ctx.createGain();
    gale1FreqDepth.gain.value = 155;
    gale1FreqLfo.connect(gale1FreqDepth);
    gale1FreqDepth.connect(gale1Filter.frequency);

    const gale1AmpLfo = this.ctx.createOscillator();
    gale1AmpLfo.type = 'sine';
    gale1AmpLfo.frequency.value = 0.062;
    const gale1AmpDepth = this.ctx.createGain();
    gale1AmpDepth.gain.value = 0.032;
    gale1AmpLfo.connect(gale1AmpDepth);
    gale1AmpDepth.connect(gale1Gain.gain);

    gale1Src.connect(gale1Filter);
    gale1Filter.connect(gale1Gain);
    gale1Gain.connect(this.ambientGain);
    gale1Src.start(0, 0.7);
    gale1FreqLfo.start();
    gale1AmpLfo.start();

    // 2B. Resonant Howling Coastal Gale #2 (higher eerie sea-wind gust, 540-1080 Hz)
    const gale2Src = this.ctx.createBufferSource();
    gale2Src.buffer = this.pinkNoiseBuffer;
    gale2Src.loop = true;

    const gale2Filter = this.ctx.createBiquadFilter();
    gale2Filter.type = 'bandpass';
    gale2Filter.frequency.value = 780;
    gale2Filter.Q.value = 4.6;

    const gale2Gain = this.ctx.createGain();
    gale2Gain.gain.value = 0.022;

    const gale2FreqLfo = this.ctx.createOscillator();
    gale2FreqLfo.type = 'sine';
    gale2FreqLfo.frequency.value = 0.125;
    const gale2FreqDepth = this.ctx.createGain();
    gale2FreqDepth.gain.value = 260;
    gale2FreqLfo.connect(gale2FreqDepth);
    gale2FreqDepth.connect(gale2Filter.frequency);

    const gale2AmpLfo = this.ctx.createOscillator();
    gale2AmpLfo.type = 'sine';
    gale2AmpLfo.frequency.value = 0.095;
    const gale2AmpDepth = this.ctx.createGain();
    gale2AmpDepth.gain.value = 0.018;
    gale2AmpLfo.connect(gale2AmpDepth);
    gale2AmpDepth.connect(gale2Gain.gain);

    gale2Src.connect(gale2Filter);
    gale2Filter.connect(gale2Gain);
    gale2Gain.connect(this.ambientGain);
    gale2Src.start(0, 2.4);
    gale2FreqLfo.start();
    gale2AmpLfo.start();

    // 3A. Deep Crashing Atlantic Surf Sub-Rumble (slow 0.11 Hz ocean swell)
    const surfSubSrc = this.ctx.createBufferSource();
    surfSubSrc.buffer = this.pinkNoiseBuffer;
    surfSubSrc.loop = true;

    const surfSubFilter = this.ctx.createBiquadFilter();
    surfSubFilter.type = 'lowpass';
    surfSubFilter.frequency.value = 155;
    surfSubFilter.Q.value = 1.1;

    const surfSubGain = this.ctx.createGain();
    surfSubGain.gain.value = 0.145;

    const surfLfo = this.ctx.createOscillator();
    surfLfo.type = 'sine';
    surfLfo.frequency.value = 0.11;

    const surfSubFreqDepth = this.ctx.createGain();
    surfSubFreqDepth.gain.value = 95;
    const surfSubGainDepth = this.ctx.createGain();
    surfSubGainDepth.gain.value = 0.07;

    surfLfo.connect(surfSubFreqDepth);
    surfSubFreqDepth.connect(surfSubFilter.frequency);
    surfLfo.connect(surfSubGainDepth);
    surfSubGainDepth.connect(surfSubGain.gain);

    surfSubSrc.connect(surfSubFilter);
    surfSubFilter.connect(surfSubGain);
    surfSubGain.connect(this.ambientGain);

    // 3B. Frothy Atlantic Wave-Break Wash (mid-band surf foam crest)
    const surfWashSrc = this.ctx.createBufferSource();
    surfWashSrc.buffer = this.pinkNoiseBuffer;
    surfWashSrc.loop = true;

    const surfWashFilter = this.ctx.createBiquadFilter();
    surfWashFilter.type = 'bandpass';
    surfWashFilter.frequency.value = 470;
    surfWashFilter.Q.value = 0.85;

    const surfWashGain = this.ctx.createGain();
    surfWashGain.gain.value = 0.052;

    const surfWashDepth = this.ctx.createGain();
    surfWashDepth.gain.value = 0.036;
    surfLfo.connect(surfWashDepth);
    surfWashDepth.connect(surfWashGain.gain);

    surfWashSrc.connect(surfWashFilter);
    surfWashFilter.connect(surfWashGain);
    surfWashGain.connect(this.ambientGain);

    surfSubSrc.start();
    surfWashSrc.start(0, 1.9);
    surfLfo.start();
  }

  /**
   * Rare distant low rolling North Atlantic storm thunder every ~22-35 seconds.
   */
  private scheduleDistantThunder(): void {
    if (typeof window === 'undefined') return;
    if (this.thunderTimer !== null) {
      window.clearTimeout(this.thunderTimer);
    }

    const delayMs = 22000 + Math.random() * 13000;
    this.thunderTimer = window.setTimeout(() => {
      this.playDistantThunder();
      this.scheduleDistantThunder();
    }, delayMs);
  }

  private playDistantThunder(): void {
    if (!this.ctx || !this.ambientGain || !this.pinkNoiseBuffer) return;
    if (this.ctx.state !== 'running' || this.muted) return;

    const now = this.ctx.currentTime;
    const totalDur = 4.8 + Math.random() * 2.0;

    // Distant muffled initial rumble + 2 secondary rolling cloud echoes
    const rolls = [
      { offset: 0, peak: 0.24, cut: 195, dur: totalDur * 0.72 },
      { offset: 0.65 + Math.random() * 0.35, peak: 0.19, cut: 135, dur: totalDur * 0.75 },
      { offset: 1.55 + Math.random() * 0.45, peak: 0.13, cut: 95, dur: totalDur * 0.65 },
    ];

    rolls.forEach(({ offset, peak, cut, dur }) => {
      const t = now + offset;
      const src = this.ctx!.createBufferSource();
      src.buffer = this.pinkNoiseBuffer!;
      src.loop = true;

      const lp = this.ctx!.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.setValueAtTime(cut * 1.45, t);
      lp.frequency.exponentialRampToValueAtTime(Math.max(42, cut * 0.48), t + dur);
      lp.Q.value = 1.2;

      const gain = this.ctx!.createGain();
      gain.gain.setValueAtTime(0.0001, t);
      gain.gain.linearRampToValueAtTime(peak, t + 0.22);
      gain.gain.exponentialRampToValueAtTime(peak * 0.45, t + dur * 0.42);
      gain.gain.exponentialRampToValueAtTime(0.0001, t + dur);

      src.connect(lp);
      lp.connect(gain);
      gain.connect(this.ambientGain!);
      src.start(t, Math.random() * 2.5);
      src.stop(t + dur + 0.05);
    });
  }

  /**
   * Visceral weighted medieval steel & leather weapon swing.
   */
  public playSwing(heavy = false): void {
    const ctx = this.ensureReady();
    if (!ctx || !this.sfxGain || !this.noiseBuffer || !this.pinkNoiseBuffer) return;

    const now = ctx.currentTime;
    const dur = heavy ? 0.38 : 0.22;

    // 1. Deep weighted air-displacement whoosh
    const bodySrc = ctx.createBufferSource();
    bodySrc.buffer = this.pinkNoiseBuffer;

    const bodyBp = ctx.createBiquadFilter();
    bodyBp.type = 'bandpass';
    bodyBp.Q.value = heavy ? 1.5 : 2.1;
    bodyBp.frequency.setValueAtTime(heavy ? 520 : 960, now);
    bodyBp.frequency.exponentialRampToValueAtTime(heavy ? 125 : 260, now + dur);

    const bodyGain = ctx.createGain();
    bodyGain.gain.setValueAtTime(0.001, now);
    bodyGain.gain.linearRampToValueAtTime(heavy ? 0.42 : 0.26, now + dur * 0.22);
    bodyGain.gain.exponentialRampToValueAtTime(0.001, now + dur);

    bodySrc.connect(bodyBp);
    bodyBp.connect(bodyGain);
    bodyGain.connect(this.sfxGain);
    bodySrc.start(now);
    bodySrc.stop(now + dur + 0.03);

    // 2. Crisp steel blade edge air-cut hiss
    const edgeSrc = ctx.createBufferSource();
    edgeSrc.buffer = this.noiseBuffer;

    const edgeBp = ctx.createBiquadFilter();
    edgeBp.type = 'bandpass';
    edgeBp.Q.value = 3.2;
    edgeBp.frequency.setValueAtTime(heavy ? 1650 : 2400, now);
    edgeBp.frequency.exponentialRampToValueAtTime(heavy ? 540 : 880, now + dur * 0.85);

    const edgeGain = ctx.createGain();
    edgeGain.gain.setValueAtTime(0.001, now);
    edgeGain.gain.linearRampToValueAtTime(heavy ? 0.14 : 0.1, now + dur * 0.18);
    edgeGain.gain.exponentialRampToValueAtTime(0.001, now + dur * 0.88);

    edgeSrc.connect(edgeBp);
    edgeBp.connect(edgeGain);
    edgeGain.connect(this.sfxGain);
    edgeSrc.start(now);
    edgeSrc.stop(now + dur + 0.02);

    // 3. Subtle leather-grip heft thump on heavy swings
    if (heavy) {
      const heft = ctx.createOscillator();
      heft.type = 'triangle';
      heft.frequency.setValueAtTime(115, now);
      heft.frequency.exponentialRampToValueAtTime(48, now + 0.14);
      const hGain = ctx.createGain();
      hGain.gain.setValueAtTime(0.18, now);
      hGain.gain.exponentialRampToValueAtTime(0.001, now + 0.16);
      heft.connect(hGain);
      hGain.connect(this.sfxGain);
      heft.start(now);
      heft.stop(now + 0.18);
    }
  }

  /**
   * Heavy Soulsborne bone/stone/steel impact crunch.
   */
  public playHit(): void {
    const ctx = this.ensureReady();
    if (!ctx || !this.sfxGain || !this.noiseBuffer || !this.pinkNoiseBuffer) return;

    const now = ctx.currentTime;

    // 1. Visceral deep sub-chest impact drop
    const sub = ctx.createOscillator();
    sub.type = 'sine';
    sub.frequency.setValueAtTime(148, now);
    sub.frequency.exponentialRampToValueAtTime(34, now + 0.18);

    const subGain = ctx.createGain();
    subGain.gain.setValueAtTime(0.54, now);
    subGain.gain.exponentialRampToValueAtTime(0.001, now + 0.22);

    sub.connect(subGain);
    subGain.connect(this.sfxGain);
    sub.start(now);
    sub.stop(now + 0.24);

    // 2. Heavy bone & granite crunch noise burst
    const crunch = ctx.createBufferSource();
    crunch.buffer = this.pinkNoiseBuffer;
    const crunchBp = ctx.createBiquadFilter();
    crunchBp.type = 'bandpass';
    crunchBp.frequency.setValueAtTime(980, now);
    crunchBp.frequency.exponentialRampToValueAtTime(240, now + 0.15);
    crunchBp.Q.value = 1.1;

    const crunchGain = ctx.createGain();
    crunchGain.gain.setValueAtTime(0.46, now);
    crunchGain.gain.exponentialRampToValueAtTime(0.001, now + 0.16);

    crunch.connect(crunchBp);
    crunchBp.connect(crunchGain);
    crunchGain.connect(this.sfxGain);
    crunch.start(now);
    crunch.stop(now + 0.18);

    // 3. Sharp armor/blade crack transient
    const crack = ctx.createBufferSource();
    crack.buffer = this.noiseBuffer;
    const crackBp = ctx.createBiquadFilter();
    crackBp.type = 'bandpass';
    crackBp.frequency.value = 2150;
    crackBp.Q.value = 1.6;

    const crackGain = ctx.createGain();
    crackGain.gain.setValueAtTime(0.24, now);
    crackGain.gain.exponentialRampToValueAtTime(0.001, now + 0.065);

    crack.connect(crackBp);
    crackBp.connect(crackGain);
    crackGain.connect(this.sfxGain);
    if (this.sfxReverbSend) crackGain.connect(this.sfxReverbSend);
    crack.start(now);
    crack.stop(now + 0.08);
  }

  /**
   * Iconic Demon's Souls / Dark Souls deep metallic steel-bell parry resonance + visceral sub-bass drop!
   */
  public playPerfectParry(): void {
    const ctx = this.ensureReady();
    if (!ctx || !this.sfxGain || !this.noiseBuffer) return;

    const now = ctx.currentTime;

    // 1. Visceral Soulsborne sub-bass impact drop (118 -> 34 Hz)
    const subDrop = ctx.createOscillator();
    subDrop.type = 'sine';
    subDrop.frequency.setValueAtTime(118, now);
    subDrop.frequency.exponentialRampToValueAtTime(34, now + 0.36);

    const subGain = ctx.createGain();
    subGain.gain.setValueAtTime(0.001, now);
    subGain.gain.linearRampToValueAtTime(0.58, now + 0.01);
    subGain.gain.exponentialRampToValueAtTime(0.0008, now + 0.52);

    subDrop.connect(subGain);
    subGain.connect(this.sfxGain);
    if (this.sfxReverbSend) subGain.connect(this.sfxReverbSend);
    subDrop.start(now);
    subDrop.stop(now + 0.56);

    // 2. Forged-steel clash transient
    const clash = ctx.createBufferSource();
    clash.buffer = this.noiseBuffer;
    const clashBp = ctx.createBiquadFilter();
    clashBp.type = 'bandpass';
    clashBp.frequency.value = 3100;
    clashBp.Q.value = 2.4;

    const clashGain = ctx.createGain();
    clashGain.gain.setValueAtTime(0.001, now);
    clashGain.gain.linearRampToValueAtTime(0.36, now + 0.004);
    clashGain.gain.exponentialRampToValueAtTime(0.001, now + 0.048);

    clash.connect(clashBp);
    clashBp.connect(clashGain);
    clashGain.connect(this.sfxGain);
    if (this.sfxReverbSend) clashGain.connect(this.sfxReverbSend);
    clash.start(now);
    clash.stop(now + 0.06);

    // 3. Deep beating forged-steel bell resonance partials
    const steelPartials: ReadonlyArray<readonly [number, number, number]> = [
      [485, 0.24, 1.18],
      [488.5, 0.14, 1.12], // slow metallic shimmer beat
      [976, 0.2, 0.95],
      [1465, 0.13, 0.78],
      [2415, 0.08, 0.58],
      [3610, 0.045, 0.42],
    ];

    steelPartials.forEach(([freq, peak, decay], idx) => {
      const osc = ctx.createOscillator();
      osc.type = idx === 0 ? 'triangle' : 'sine';
      osc.frequency.setValueAtTime(freq, now);
      osc.frequency.exponentialRampToValueAtTime(freq * 0.992, now + decay);

      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0005, now);
      g.gain.linearRampToValueAtTime(peak, now + 0.006);
      g.gain.exponentialRampToValueAtTime(0.0005, now + decay);

      osc.connect(g);
      g.connect(this.sfxGain!);
      if (this.sfxReverbSend) g.connect(this.sfxReverbSend);
      osc.start(now);
      osc.stop(now + decay + 0.04);
    });
  }

  public playSpell(classId: string): void {
    const ctx = this.ensureReady();
    if (!ctx || !this.sfxGain || !this.noiseBuffer) return;

    const now = ctx.currentTime;

    if (classId === 'garde-menhir') {
      // Granite sub-boom + deep bronze rune ring
      const sub = ctx.createOscillator();
      sub.type = 'sine';
      sub.frequency.setValueAtTime(112, now);
      sub.frequency.exponentialRampToValueAtTime(32, now + 0.72);

      const subGain = ctx.createGain();
      subGain.gain.setValueAtTime(0.52, now);
      subGain.gain.exponentialRampToValueAtTime(0.001, now + 0.78);

      sub.connect(subGain);
      subGain.connect(this.sfxGain);
      if (this.sfxReverbSend) subGain.connect(this.sfxReverbSend);
      sub.start(now);
      sub.stop(now + 0.8);

      const chime = ctx.createOscillator();
      chime.type = 'triangle';
      chime.frequency.setValueAtTime(440, now + 0.03);
      const chimeGain = ctx.createGain();
      chimeGain.gain.setValueAtTime(0.16, now + 0.03);
      chimeGain.gain.exponentialRampToValueAtTime(0.001, now + 0.92);
      chime.connect(chimeGain);
      chimeGain.connect(this.sfxGain);
      if (this.sfxReverbSend) chimeGain.connect(this.sfxReverbSend);
      chime.start(now + 0.03);
      chime.stop(now + 0.95);
    } else if (classId === 'passeur-ecume') {
      // Storm foam rush whoosh + cold sea spray shimmer
      const src = ctx.createBufferSource();
      src.buffer = this.noiseBuffer;

      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.Q.value = 1.7;
      bp.frequency.setValueAtTime(360, now);
      bp.frequency.exponentialRampToValueAtTime(2200, now + 0.2);
      bp.frequency.exponentialRampToValueAtTime(480, now + 0.58);

      const gain = ctx.createGain();
      gain.gain.setValueAtTime(0.001, now);
      gain.gain.linearRampToValueAtTime(0.32, now + 0.12);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.62);

      src.connect(bp);
      bp.connect(gain);
      gain.connect(this.sfxGain);
      if (this.sfxReverbSend) gain.connect(this.sfxReverbSend);
      src.start(now);
      src.stop(now + 0.66);
    } else if (classId === 'barde-tisseur') {
      // Haunting Celtic harmonic minor chord arpeggio
      const notes = [293.66, 349.23, 440.0, 587.33, 659.25];
      notes.forEach((freq, i) => {
        const t = now + i * 0.055;
        const osc = ctx.createOscillator();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(freq, t);

        const gain = ctx.createGain();
        gain.gain.setValueAtTime(0.001, t);
        gain.gain.linearRampToValueAtTime(0.16, t + 0.016);
        gain.gain.exponentialRampToValueAtTime(0.001, t + 0.95);

        osc.connect(gain);
        gain.connect(this.sfxGain!);
        if (this.sfxReverbSend) gain.connect(this.sfxReverbSend);
        osc.start(t);
        osc.stop(t + 1.0);
      });
    } else {
      // Ombrier du Yeun: eerie spectral Phrygian whisper + dark drone
      const freqs = [311.13, 329.63, 466.16];
      freqs.forEach((freq, i) => {
        const osc = ctx.createOscillator();
        osc.type = i === 0 ? 'sine' : 'triangle';
        osc.frequency.setValueAtTime(freq, now);
        osc.frequency.exponentialRampToValueAtTime(freq * 0.96, now + 1.15);

        const gain = ctx.createGain();
        gain.gain.setValueAtTime(0.001, now);
        gain.gain.linearRampToValueAtTime(0.12, now + 0.09);
        gain.gain.exponentialRampToValueAtTime(0.001, now + 1.2);

        osc.connect(gain);
        gain.connect(this.sfxGain!);
        if (this.sfxReverbSend) gain.connect(this.sfxReverbSend);
        osc.start(now);
        osc.stop(now + 1.25);
      });
    }
  }

  public playRuneChime(stepIndex: number, perfect: boolean): void {
    const ctx = this.ensureReady();
    if (!ctx || !this.sfxGain) return;

    const now = ctx.currentTime;
    const baseFreq = PENTATONIC_FREQS[Math.abs(stepIndex) % PENTATONIC_FREQS.length];

    const osc = ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(baseFreq, now);

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(perfect ? 0.24 : 0.16, now + 0.014);
    gain.gain.exponentialRampToValueAtTime(0.001, now + (perfect ? 0.95 : 0.58));

    osc.connect(gain);
    gain.connect(this.sfxGain);
    if (this.sfxReverbSend) gain.connect(this.sfxReverbSend);
    osc.start(now);
    osc.stop(now + 1.0);

    if (perfect) {
      const shimmer = ctx.createOscillator();
      shimmer.type = 'triangle';
      shimmer.frequency.setValueAtTime(baseFreq * 2, now + 0.04);

      const sGain = ctx.createGain();
      sGain.gain.setValueAtTime(0.001, now + 0.04);
      sGain.gain.linearRampToValueAtTime(0.1, now + 0.07);
      sGain.gain.exponentialRampToValueAtTime(0.001, now + 0.88);

      shimmer.connect(sGain);
      sGain.connect(this.sfxGain);
      if (this.sfxReverbSend) sGain.connect(this.sfxReverbSend);
      shimmer.start(now + 0.04);
      shimmer.stop(now + 0.94);
    }
  }

  /**
   * Earth-shaking granite tremor + haunting bronze abbey bell + spectral gothic choir chord!
   */
  public playMenhirAwaken(): void {
    const ctx = this.ensureReady();
    if (!ctx || !this.sfxGain || !this.pinkNoiseBuffer) return;

    const now = ctx.currentTime;

    // 1. Earth-shaking granite sub-tremor (58 -> 26 Hz) + grinding stone rumble
    const sub = ctx.createOscillator();
    sub.type = 'sine';
    sub.frequency.setValueAtTime(58, now);
    sub.frequency.exponentialRampToValueAtTime(26, now + 2.4);

    const subGain = ctx.createGain();
    subGain.gain.setValueAtTime(0.001, now);
    subGain.gain.linearRampToValueAtTime(0.46, now + 0.22);
    subGain.gain.exponentialRampToValueAtTime(0.001, now + 2.6);

    sub.connect(subGain);
    subGain.connect(this.sfxGain);
    if (this.sfxReverbSend) subGain.connect(this.sfxReverbSend);
    sub.start(now);
    sub.stop(now + 2.7);

    const stoneGrind = ctx.createBufferSource();
    stoneGrind.buffer = this.pinkNoiseBuffer;
    const stoneLp = ctx.createBiquadFilter();
    stoneLp.type = 'lowpass';
    stoneLp.frequency.setValueAtTime(260, now);
    stoneLp.frequency.exponentialRampToValueAtTime(75, now + 2.2);

    const stoneGain = ctx.createGain();
    stoneGain.gain.setValueAtTime(0.001, now);
    stoneGain.gain.linearRampToValueAtTime(0.32, now + 0.35);
    stoneGain.gain.exponentialRampToValueAtTime(0.001, now + 2.3);

    stoneGrind.connect(stoneLp);
    stoneLp.connect(stoneGain);
    stoneGain.connect(this.sfxGain);
    stoneGrind.start(now);
    stoneGrind.stop(now + 2.4);

    // 2. Haunting submerged Bronze Abbey Bell ("Le Glas d'Ys" on D3 = 146.83 Hz)
    const bellBase = 146.83;
    BRONZE_BELL_PARTIALS.forEach(([ratio, amp, decay]) => {
      const osc = ctx.createOscillator();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(bellBase * ratio, now + 0.08);

      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0005, now + 0.08);
      g.gain.linearRampToValueAtTime(amp * 0.42, now + 0.1);
      g.gain.exponentialRampToValueAtTime(0.0005, now + 0.08 + decay);

      osc.connect(g);
      g.connect(this.sfxGain!);
      if (this.sfxReverbSend) g.connect(this.sfxReverbSend);
      osc.start(now + 0.08);
      osc.stop(now + 0.12 + decay);
    });

    // 3. Spectral Gothic Choir Chord (D3, A3, D4, F4, A4 through warm "Oo/Ah" vocal formant filter)
    const choirFreqs = [146.83, 220.0, 293.66, 349.23, 440.0];
    const choirFormant1 = ctx.createBiquadFilter();
    choirFormant1.type = 'bandpass';
    choirFormant1.frequency.setValueAtTime(380, now + 0.25);
    choirFormant1.frequency.exponentialRampToValueAtTime(640, now + 2.2);
    choirFormant1.Q.value = 3.5;

    const choirFormant2 = ctx.createBiquadFilter();
    choirFormant2.type = 'bandpass';
    choirFormant2.frequency.setValueAtTime(860, now + 0.25);
    choirFormant2.frequency.exponentialRampToValueAtTime(1120, now + 2.2);
    choirFormant2.Q.value = 4.2;

    const choirBus = ctx.createGain();
    choirBus.gain.setValueAtTime(0.0005, now + 0.22);
    choirBus.gain.linearRampToValueAtTime(0.24, now + 1.05);
    choirBus.gain.exponentialRampToValueAtTime(0.0005, now + 3.4);

    choirFormant1.connect(choirBus);
    choirFormant2.connect(choirBus);
    choirBus.connect(this.sfxGain);
    if (this.sfxReverbSend) choirBus.connect(this.sfxReverbSend);

    choirFreqs.forEach((freq, idx) => {
      const t = now + 0.22 + idx * 0.05;
      const osc = ctx.createOscillator();
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(freq, t);
      osc.detune.setValueAtTime((idx % 2 === 0 ? 1 : -1) * 5.5, t);

      const g = ctx.createGain();
      g.gain.value = 0.22;
      osc.connect(g);
      g.connect(choirFormant1);
      g.connect(choirFormant2);
      osc.start(t);
      osc.stop(now + 3.5);
    });
  }

  public playOarSplash(quality: 'perfect' | 'good' | 'miss'): void {
    const ctx = this.ensureReady();
    if (!ctx || !this.sfxGain || !this.noiseBuffer) return;

    const now = ctx.currentTime;
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuffer;

    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';

    const gain = ctx.createGain();

    if (quality === 'miss') {
      // Messy choppy slosh + dull wet oak knock
      filter.frequency.setValueAtTime(620, now);
      filter.frequency.exponentialRampToValueAtTime(220, now + 0.36);
      filter.Q.value = 0.8;

      gain.gain.setValueAtTime(0.001, now);
      gain.gain.linearRampToValueAtTime(0.28, now + 0.05);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.38);

      const knock = ctx.createOscillator();
      knock.type = 'triangle';
      knock.frequency.setValueAtTime(190, now);
      knock.frequency.exponentialRampToValueAtTime(85, now + 0.09);
      const kGain = ctx.createGain();
      kGain.gain.setValueAtTime(0.22, now);
      kGain.gain.exponentialRampToValueAtTime(0.001, now + 0.1);
      knock.connect(kGain);
      kGain.connect(this.sfxGain);
      knock.start(now);
      knock.stop(now + 0.11);
    } else {
      // Clean rhythmic Atlantic water plunge
      const isPerfect = quality === 'perfect';
      filter.frequency.setValueAtTime(isPerfect ? 980 : 780, now);
      filter.frequency.exponentialRampToValueAtTime(260, now + 0.3);
      filter.Q.value = isPerfect ? 1.7 : 1.3;

      gain.gain.setValueAtTime(0.001, now);
      gain.gain.linearRampToValueAtTime(isPerfect ? 0.24 : 0.18, now + 0.06);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.34);

      if (isPerfect) {
        const accent = ctx.createOscillator();
        accent.type = 'sine';
        accent.frequency.setValueAtTime(587.33, now + 0.02);
        const aGain = ctx.createGain();
        aGain.gain.setValueAtTime(0.001, now + 0.02);
        aGain.gain.linearRampToValueAtTime(0.075, now + 0.05);
        aGain.gain.exponentialRampToValueAtTime(0.001, now + 0.32);
        accent.connect(aGain);
        aGain.connect(this.sfxGain);
        accent.start(now + 0.02);
        accent.stop(now + 0.35);
      }
    }

    src.connect(filter);
    filter.connect(gain);
    gain.connect(this.sfxGain);
    src.start(now);
    src.stop(now + 0.42);
  }

  public playHeartbeat(): void {
    const ctx = this.ensureReady();
    if (!ctx || !this.sfxGain) return;

    const now = ctx.currentTime;
    const beats = [
      { offset: 0, freq: 58, amp: 0.34 },
      { offset: 0.19, freq: 48, amp: 0.24 },
    ];

    beats.forEach(({ offset, freq, amp }) => {
      const t = now + offset;
      const osc = ctx.createOscillator();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, t);
      osc.frequency.exponentialRampToValueAtTime(30, t + 0.15);

      const gain = ctx.createGain();
      gain.gain.setValueAtTime(0.001, t);
      gain.gain.linearRampToValueAtTime(amp, t + 0.025);
      gain.gain.exponentialRampToValueAtTime(0.001, t + 0.18);

      osc.connect(gain);
      gain.connect(this.sfxGain!);
      osc.start(t);
      osc.stop(t + 0.2);
    });
  }

  public playUiClick(): void {
    const ctx = this.ensureReady();
    if (!ctx || !this.sfxGain) return;

    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(540, now);
    osc.frequency.exponentialRampToValueAtTime(210, now + 0.045);

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.11, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.05);

    osc.connect(gain);
    gain.connect(this.sfxGain);
    osc.start(now);
    osc.stop(now + 0.06);
  }

  public playDodge(): void {
    const ctx = this.ensureReady();
    if (!ctx || !this.sfxGain || !this.pinkNoiseBuffer) return;

    const now = ctx.currentTime;
    const src = ctx.createBufferSource();
    src.buffer = this.pinkNoiseBuffer;

    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.Q.value = 1.9;
    filter.frequency.setValueAtTime(460, now);
    filter.frequency.exponentialRampToValueAtTime(1480, now + 0.09);
    filter.frequency.exponentialRampToValueAtTime(360, now + 0.25);

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(0.24, now + 0.045);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.26);

    src.connect(filter);
    filter.connect(gain);
    gain.connect(this.sfxGain);
    src.start(now);
    src.stop(now + 0.28);
  }

  /**
   * FF7-style cinematic slow-motion impact:
   * - Deep time-dilation bass drop (95 Hz -> 34 Hz sub-sweep)
   * - Airy reverse-whoosh suction leading into the impact apex
   * - Crisp forged-steel / granite impact transient blooming in cove reverb
   */
  public playSlowMoImpact(heavy = false): void {
    const ctx = this.ensureReady();
    if (!ctx || !this.sfxGain || !this.noiseBuffer || !this.pinkNoiseBuffer) return;

    const now = ctx.currentTime;
    const dropDur = heavy ? 0.68 : 0.48;

    // 1. Airy reverse-whoosh time-dilation suction (0..95ms)
    const whoosh = ctx.createBufferSource();
    whoosh.buffer = this.pinkNoiseBuffer;
    const wBp = ctx.createBiquadFilter();
    wBp.type = 'bandpass';
    wBp.Q.value = 1.6;
    wBp.frequency.setValueAtTime(260, now);
    wBp.frequency.exponentialRampToValueAtTime(heavy ? 1850 : 1420, now + 0.095);

    const wGain = ctx.createGain();
    wGain.gain.setValueAtTime(0.001, now);
    wGain.gain.exponentialRampToValueAtTime(heavy ? 0.34 : 0.24, now + 0.092);
    wGain.gain.exponentialRampToValueAtTime(0.001, now + 0.16);

    whoosh.connect(wBp);
    wBp.connect(wGain);
    wGain.connect(this.sfxGain);
    if (this.sfxReverbSend) wGain.connect(this.sfxReverbSend);
    whoosh.start(now);
    whoosh.stop(now + 0.18);

    // 2. Deep cinematic time-dilation sub-bass drop (95 Hz -> 34 Hz)
    const impactTime = now + 0.065;
    const sub = ctx.createOscillator();
    sub.type = 'sine';
    sub.frequency.setValueAtTime(95, impactTime);
    sub.frequency.exponentialRampToValueAtTime(34, impactTime + dropDur);

    const subGain = ctx.createGain();
    subGain.gain.setValueAtTime(0.001, impactTime);
    subGain.gain.linearRampToValueAtTime(heavy ? 0.68 : 0.52, impactTime + 0.016);
    subGain.gain.exponentialRampToValueAtTime(heavy ? 0.24 : 0.16, impactTime + dropDur * 0.45);
    subGain.gain.exponentialRampToValueAtTime(0.0008, impactTime + dropDur + 0.12);

    sub.connect(subGain);
    subGain.connect(this.sfxGain);
    if (this.sfxReverbSend) subGain.connect(this.sfxReverbSend);
    sub.start(impactTime);
    sub.stop(impactTime + dropDur + 0.16);

    // 3. Crisp steel/stone impact crunch transient
    const crack = ctx.createBufferSource();
    crack.buffer = this.noiseBuffer;
    const cBp = ctx.createBiquadFilter();
    cBp.type = 'bandpass';
    cBp.frequency.setValueAtTime(heavy ? 1950 : 2300, impactTime);
    cBp.frequency.exponentialRampToValueAtTime(360, impactTime + 0.18);
    cBp.Q.value = 1.4;

    const cGain = ctx.createGain();
    cGain.gain.setValueAtTime(0.001, impactTime);
    cGain.gain.linearRampToValueAtTime(heavy ? 0.42 : 0.3, impactTime + 0.006);
    cGain.gain.exponentialRampToValueAtTime(0.001, impactTime + 0.21);

    crack.connect(cBp);
    cBp.connect(cGain);
    cGain.connect(this.sfxGain);
    if (this.sfxReverbSend) cGain.connect(this.sfxReverbSend);
    crack.start(impactTime);
    crack.stop(impactTime + 0.24);

    // 4. Heavy forged metallic ring tail on heavy/crit impacts
    if (heavy) {
      const ring = ctx.createOscillator();
      ring.type = 'triangle';
      ring.frequency.setValueAtTime(293.66, impactTime); // D4 resonant steel core
      ring.frequency.exponentialRampToValueAtTime(278, impactTime + 0.72);
      const rGain = ctx.createGain();
      rGain.gain.setValueAtTime(0.001, impactTime);
      rGain.gain.linearRampToValueAtTime(0.16, impactTime + 0.015);
      rGain.gain.exponentialRampToValueAtTime(0.0008, impactTime + 0.76);
      ring.connect(rGain);
      rGain.connect(this.sfxGain);
      if (this.sfxReverbSend) rGain.connect(this.sfxReverbSend);
      ring.start(impactTime);
      ring.stop(impactTime + 0.8);
    }
  }

  /**
   * Atmospheric rising dark-fantasy elemental spell charge tailored to each Breton class.
   */
  public playSpellCharge(classId: string): void {
    const ctx = this.ensureReady();
    if (!ctx || !this.sfxGain || !this.pinkNoiseBuffer) return;

    const now = ctx.currentTime;
    const dur = 0.78;

    if (classId === 'garde-menhir') {
      // Rising granite earth tremor + cyan carved-rune harmonic resonance
      const hum = ctx.createOscillator();
      hum.type = 'sine';
      hum.frequency.setValueAtTime(52, now);
      hum.frequency.exponentialRampToValueAtTime(110, now + dur);

      const hGain = ctx.createGain();
      hGain.gain.setValueAtTime(0.001, now);
      hGain.gain.exponentialRampToValueAtTime(0.36, now + dur * 0.88);
      hGain.gain.exponentialRampToValueAtTime(0.001, now + dur + 0.14);

      hum.connect(hGain);
      hGain.connect(this.sfxGain);
      if (this.sfxReverbSend) hGain.connect(this.sfxReverbSend);
      hum.start(now);
      hum.stop(now + dur + 0.18);

      const rune = ctx.createOscillator();
      rune.type = 'triangle';
      rune.frequency.setValueAtTime(293.66, now);
      rune.frequency.exponentialRampToValueAtTime(587.33, now + dur);

      const rGain = ctx.createGain();
      rGain.gain.setValueAtTime(0.001, now);
      rGain.gain.exponentialRampToValueAtTime(0.16, now + dur * 0.85);
      rGain.gain.exponentialRampToValueAtTime(0.001, now + dur + 0.16);

      rune.connect(rGain);
      rGain.connect(this.sfxGain);
      if (this.sfxReverbSend) rGain.connect(this.sfxReverbSend);
      rune.start(now);
      rune.stop(now + dur + 0.2);
    } else if (classId === 'passeur-ecume') {
      // Swirling Atlantic gale rush + storm-forged harpoon harmonic glint
      const wind = ctx.createBufferSource();
      wind.buffer = this.pinkNoiseBuffer;
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.Q.value = 2.4;
      bp.frequency.setValueAtTime(260, now);
      bp.frequency.exponentialRampToValueAtTime(2150, now + dur);

      const wGain = ctx.createGain();
      wGain.gain.setValueAtTime(0.001, now);
      wGain.gain.exponentialRampToValueAtTime(0.32, now + dur * 0.86);
      wGain.gain.exponentialRampToValueAtTime(0.001, now + dur + 0.12);

      wind.connect(bp);
      bp.connect(wGain);
      wGain.connect(this.sfxGain);
      if (this.sfxReverbSend) wGain.connect(this.sfxReverbSend);
      wind.start(now);
      wind.stop(now + dur + 0.16);

      const glint = ctx.createOscillator();
      glint.type = 'sine';
      glint.frequency.setValueAtTime(440, now);
      glint.frequency.exponentialRampToValueAtTime(880, now + dur);
      const gGain = ctx.createGain();
      gGain.gain.setValueAtTime(0.001, now);
      gGain.gain.exponentialRampToValueAtTime(0.14, now + dur * 0.88);
      gGain.gain.exponentialRampToValueAtTime(0.001, now + dur + 0.14);
      glint.connect(gGain);
      gGain.connect(this.sfxGain);
      if (this.sfxReverbSend) gGain.connect(this.sfxReverbSend);
      glint.start(now);
      glint.stop(now + dur + 0.18);
    } else if (classId === 'barde-tisseur') {
      // Rising Celtic harmonic minor chordal bloom (D4 -> A4 -> D5 -> F5)
      const freqs = [293.66, 440.0, 587.33, 698.46];
      freqs.forEach((f, idx) => {
        const t = now + idx * 0.11;
        const osc = ctx.createOscillator();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(f * 0.96, t);
        osc.frequency.exponentialRampToValueAtTime(f, t + 0.35);

        const g = ctx.createGain();
        g.gain.setValueAtTime(0.001, t);
        g.gain.linearRampToValueAtTime(0.13, t + 0.25);
        g.gain.exponentialRampToValueAtTime(0.001, now + dur + 0.25);

        osc.connect(g);
        g.connect(this.sfxGain!);
        if (this.sfxReverbSend) g.connect(this.sfxReverbSend);
        osc.start(t);
        osc.stop(now + dur + 0.3);
      });
    } else {
      // Ombrier du Yeun: eerie rising Phrygian shadow-mist shimmer + briar rustle
      const freqs = [311.13, 329.63, 466.16];
      freqs.forEach((f, idx) => {
        const osc = ctx.createOscillator();
        osc.type = idx === 0 ? 'sine' : 'triangle';
        osc.frequency.setValueAtTime(f * 0.92, now);
        osc.frequency.exponentialRampToValueAtTime(f * 1.04, now + dur);

        const g = ctx.createGain();
        g.gain.setValueAtTime(0.001, now);
        g.gain.exponentialRampToValueAtTime(0.11, now + dur * 0.85);
        g.gain.exponentialRampToValueAtTime(0.001, now + dur + 0.18);

        osc.connect(g);
        g.connect(this.sfxGain!);
        if (this.sfxReverbSend) g.connect(this.sfxReverbSend);
        osc.start(now);
        osc.stop(now + dur + 0.22);
      });

      const mist = ctx.createBufferSource();
      mist.buffer = this.pinkNoiseBuffer;
      const mBp = ctx.createBiquadFilter();
      mBp.type = 'bandpass';
      mBp.Q.value = 3.0;
      mBp.frequency.setValueAtTime(620, now);
      mBp.frequency.exponentialRampToValueAtTime(1650, now + dur);
      const mGain = ctx.createGain();
      mGain.gain.setValueAtTime(0.001, now);
      mGain.gain.exponentialRampToValueAtTime(0.18, now + dur * 0.85);
      mGain.gain.exponentialRampToValueAtTime(0.001, now + dur + 0.14);
      mist.connect(mBp);
      mBp.connect(mGain);
      mGain.connect(this.sfxGain);
      if (this.sfxReverbSend) mGain.connect(this.sfxReverbSend);
      mist.start(now);
      mist.stop(now + dur + 0.18);
    }
  }

  /**
   * Chilling low dissonant abyssal brass-horn + spectral shriek cue for Crimson Unblockable
   * Dodge-Only boss attacks — unmistakable by ear vs. the high crystalline gold parry ping!
   */
  public playCrimsonTelegraph(): void {
    const ctx = this.ensureReady();
    if (!ctx || !this.sfxGain || !this.pinkNoiseBuffer) return;

    const now = ctx.currentTime;
    const dur = 0.68;

    // 1. Dissonant abyssal brass war-horn cluster (Eb2 + E2 minor-2nd + A2 tritone)
    const hornBus = ctx.createGain();
    hornBus.gain.setValueAtTime(0.0005, now);
    hornBus.gain.linearRampToValueAtTime(0.42, now + 0.055);
    hornBus.gain.exponentialRampToValueAtTime(0.24, now + 0.34);
    hornBus.gain.exponentialRampToValueAtTime(0.0005, now + dur);

    const brassLp = ctx.createBiquadFilter();
    brassLp.type = 'lowpass';
    brassLp.Q.value = 2.6;
    brassLp.frequency.setValueAtTime(220, now);
    brassLp.frequency.exponentialRampToValueAtTime(980, now + 0.14);
    brassLp.frequency.exponentialRampToValueAtTime(340, now + dur);

    brassLp.connect(hornBus);
    hornBus.connect(this.sfxGain);
    if (this.sfxReverbSend) hornBus.connect(this.sfxReverbSend);

    const hornFreqs: ReadonlyArray<readonly [number, number]> = [
      [77.78, 0.44], // Eb2 abyssal pedal
      [82.41, 0.3], // E2 chilling minor-2nd friction
      [110.0, 0.34], // A2 sinister tritone
      [155.56, 0.22], // Eb3 horn overtone
    ];

    hornFreqs.forEach(([freq, amp]) => {
      const osc = ctx.createOscillator();
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(freq * 1.03, now);
      osc.frequency.exponentialRampToValueAtTime(freq * 0.96, now + dur);

      const g = ctx.createGain();
      g.gain.value = amp;

      osc.connect(g);
      g.connect(brassLp);
      osc.start(now);
      osc.stop(now + dur + 0.04);
    });

    // 2. Eerie falling spectral shriek overtone (unmistakable crimson danger!)
    const shriekSrc = ctx.createBufferSource();
    shriekSrc.buffer = this.pinkNoiseBuffer;

    const shriekBp = ctx.createBiquadFilter();
    shriekBp.type = 'bandpass';
    shriekBp.Q.value = 5.4;
    shriekBp.frequency.setValueAtTime(840, now);
    shriekBp.frequency.exponentialRampToValueAtTime(480, now + 0.46);

    const shriekGain = ctx.createGain();
    shriekGain.gain.setValueAtTime(0.0005, now);
    shriekGain.gain.linearRampToValueAtTime(0.32, now + 0.045);
    shriekGain.gain.exponentialRampToValueAtTime(0.0005, now + 0.48);

    shriekSrc.connect(shriekBp);
    shriekBp.connect(shriekGain);
    shriekGain.connect(this.sfxGain);
    if (this.sfxReverbSend) shriekGain.connect(this.sfxReverbSend);
    shriekSrc.start(now);
    shriekSrc.stop(now + 0.52);
  }

  /**
   * Subtle, organic surface-aware footsteps with ±12% pitch & gentle velocity randomization.
   */
  public playFootstep(surface: 'mud' | 'stone' | 'wood', sprint: boolean): void {
    const ctx = this.ensureReady();
    if (!ctx || !this.sfxGain || !this.pinkNoiseBuffer || !this.noiseBuffer) return;

    const now = ctx.currentTime;
    const pitchJitter = 0.88 + Math.random() * 0.24; // ±12%
    const velJitter = 0.86 + Math.random() * 0.28;
    const sprintBoost = sprint ? 1.32 : 1.0;
    const level = sprintBoost * velJitter;

    if (surface === 'mud') {
      // Soft damp wet earth thud + delicate squelch
      const mudSrc = ctx.createBufferSource();
      mudSrc.buffer = this.pinkNoiseBuffer;

      const mudBp = ctx.createBiquadFilter();
      mudBp.type = 'bandpass';
      mudBp.frequency.setValueAtTime(420 * pitchJitter, now);
      mudBp.frequency.exponentialRampToValueAtTime(190 * pitchJitter, now + 0.095);
      mudBp.Q.value = 1.25;

      const mudGain = ctx.createGain();
      mudGain.gain.setValueAtTime(0.0005, now);
      mudGain.gain.linearRampToValueAtTime(0.085 * level, now + 0.012);
      mudGain.gain.exponentialRampToValueAtTime(0.0005, now + 0.11);

      mudSrc.connect(mudBp);
      mudBp.connect(mudGain);
      mudGain.connect(this.sfxGain);
      mudSrc.start(now, Math.random() * 3.5);
      mudSrc.stop(now + 0.12);

      // Tiny wet squelch shimmer
      const wetSrc = ctx.createBufferSource();
      wetSrc.buffer = this.noiseBuffer;
      const wetBp = ctx.createBiquadFilter();
      wetBp.type = 'bandpass';
      wetBp.frequency.value = 1280 * pitchJitter;
      wetBp.Q.value = 2.4;
      const wetGain = ctx.createGain();
      wetGain.gain.setValueAtTime(0.0005, now + 0.015);
      wetGain.gain.linearRampToValueAtTime(0.032 * level, now + 0.028);
      wetGain.gain.exponentialRampToValueAtTime(0.0005, now + 0.085);
      wetSrc.connect(wetBp);
      wetBp.connect(wetGain);
      wetGain.connect(this.sfxGain);
      wetSrc.start(now + 0.015, Math.random() * 2.0);
      wetSrc.stop(now + 0.095);
    } else if (surface === 'stone') {
      // Crisp resonant wet flagstone heel tap
      const tapSrc = ctx.createBufferSource();
      tapSrc.buffer = this.noiseBuffer;

      const tapBp = ctx.createBiquadFilter();
      tapBp.type = 'bandpass';
      tapBp.frequency.setValueAtTime(1750 * pitchJitter, now);
      tapBp.frequency.exponentialRampToValueAtTime(720 * pitchJitter, now + 0.055);
      tapBp.Q.value = 2.6;

      const tapGain = ctx.createGain();
      tapGain.gain.setValueAtTime(0.0005, now);
      tapGain.gain.linearRampToValueAtTime(0.078 * level, now + 0.004);
      tapGain.gain.exponentialRampToValueAtTime(0.0005, now + 0.068);

      tapSrc.connect(tapBp);
      tapBp.connect(tapGain);
      tapGain.connect(this.sfxGain);
      tapSrc.start(now, Math.random() * 2.0);
      tapSrc.stop(now + 0.075);

      // Subtle wet granite low-mid knock
      const body = ctx.createOscillator();
      body.type = 'triangle';
      body.frequency.setValueAtTime(240 * pitchJitter, now);
      body.frequency.exponentialRampToValueAtTime(105 * pitchJitter, now + 0.045);
      const bGain = ctx.createGain();
      bGain.gain.setValueAtTime(0.055 * level, now);
      bGain.gain.exponentialRampToValueAtTime(0.0005, now + 0.052);
      body.connect(bGain);
      bGain.connect(this.sfxGain);
      body.start(now);
      body.stop(now + 0.06);
    } else {
      // Hollow wet wooden pier plank step + occasional subtle timber creak
      const plank = ctx.createOscillator();
      plank.type = 'triangle';
      plank.frequency.setValueAtTime(175 * pitchJitter, now);
      plank.frequency.exponentialRampToValueAtTime(86 * pitchJitter, now + 0.085);

      const pLp = ctx.createBiquadFilter();
      pLp.type = 'lowpass';
      pLp.frequency.value = 520;

      const pGain = ctx.createGain();
      pGain.gain.setValueAtTime(0.0005, now);
      pGain.gain.linearRampToValueAtTime(0.11 * level, now + 0.006);
      pGain.gain.exponentialRampToValueAtTime(0.0005, now + 0.095);

      plank.connect(pLp);
      pLp.connect(pGain);
      pGain.connect(this.sfxGain);
      plank.start(now);
      plank.stop(now + 0.11);

      // Crisp plank heel knock
      const knockSrc = ctx.createBufferSource();
      knockSrc.buffer = this.pinkNoiseBuffer;
      const kBp = ctx.createBiquadFilter();
      kBp.type = 'bandpass';
      kBp.frequency.value = 760 * pitchJitter;
      kBp.Q.value = 2.0;
      const kGain = ctx.createGain();
      kGain.gain.setValueAtTime(0.0005, now);
      kGain.gain.linearRampToValueAtTime(0.07 * level, now + 0.005);
      kGain.gain.exponentialRampToValueAtTime(0.0005, now + 0.06);
      knockSrc.connect(kBp);
      kBp.connect(kGain);
      kGain.connect(this.sfxGain);
      knockSrc.start(now, Math.random() * 3.5);
      knockSrc.stop(now + 0.07);

      // Subtle pier timber creak (~35% of steps)
      if (Math.random() < 0.35) {
        const creak = ctx.createOscillator();
        creak.type = 'sawtooth';
        creak.frequency.setValueAtTime(310 * pitchJitter, now + 0.02);
        creak.frequency.exponentialRampToValueAtTime(245 * pitchJitter, now + 0.14);
        const cBp = ctx.createBiquadFilter();
        cBp.type = 'bandpass';
        cBp.frequency.value = 540 * pitchJitter;
        cBp.Q.value = 6.0;
        const cGain = ctx.createGain();
        cGain.gain.setValueAtTime(0.0005, now + 0.02);
        cGain.gain.linearRampToValueAtTime(0.024 * level, now + 0.055);
        cGain.gain.exponentialRampToValueAtTime(0.0005, now + 0.145);
        creak.connect(cBp);
        cBp.connect(cGain);
        cGain.connect(this.sfxGain);
        creak.start(now + 0.02);
        creak.stop(now + 0.16);
      }
    }
  }

  /**
   * Warm arcane discovery chime for Lore Steles (mysterious stone-harp) and Relics d'Ys (golden harmonic).
   */
  public playArcaneDiscovery(isRelic = false): void {
    const ctx = this.ensureReady();
    if (!ctx || !this.sfxGain) return;

    const now = ctx.currentTime;
    const notes = isRelic
      ? [293.66, 369.99, 440.0, 587.33, 659.25] // Warm golden D-major/add9 relic arpeggio
      : [293.66, 440.0, 659.25]; // Hushed D-fifth/ninth ancient Breton stele chime

    notes.forEach((freq, idx) => {
      const t = now + idx * (isRelic ? 0.068 : 0.095);
      const decay = isRelic ? 1.45 : 1.15;

      const osc = ctx.createOscillator();
      osc.type = idx % 2 === 0 ? 'sine' : 'triangle';
      osc.frequency.setValueAtTime(freq, t);

      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0005, t);
      g.gain.linearRampToValueAtTime(isRelic ? 0.17 : 0.13, t + 0.02);
      g.gain.exponentialRampToValueAtTime(0.0005, t + decay);

      osc.connect(g);
      g.connect(this.sfxGain!);
      if (this.sfxReverbSend) g.connect(this.sfxReverbSend);
      osc.start(t);
      osc.stop(t + decay + 0.05);
    });
  }
}

export const soundEngine = new SoundEngine();
