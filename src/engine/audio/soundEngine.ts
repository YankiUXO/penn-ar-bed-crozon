import type { AmbienceProfile } from '../../config/worldContract';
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

function clamp01(v: number): number {
  return Math.max(0, Math.min(1, v));
}

class SoundEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private ambientGain: GainNode | null = null;
  private rainFilter: BiquadFilterNode | null = null;
  private rainBusGain: GainNode | null = null;
  private coastalGain: GainNode | null = null;
  private hearthGain: GainNode | null = null;
  private creekGain: GainNode | null = null;
  private bogGain: GainNode | null = null;
  private sfxGain: GainNode | null = null;
  private sfxReverbSend: GainNode | null = null;
  private noiseBuffer: AudioBuffer | null = null;
  private pinkNoiseBuffer: AudioBuffer | null = null;
  private thunderTimer: number | null = null;
  private emberTimer: number | null = null;
  private wildlifeTimer: number | null = null;
  private lastAmbience: AmbienceProfile = {
    hearth: 0.58,
    creek: 0.12,
    coast: 0.42,
    bog: 0.0,
    insideShelter: false,
  };
  private insideShelter = false;
  private hearthLevel = 0.58;
  private weatherRainIntensity = 0.48;
  private weatherWindStrength = 0.5;
  private nightFactor = 0.0;
  private seagullActivity = 0.85;
  private gale1GainNode: GainNode | null = null;
  private gale2GainNode: GainNode | null = null;
  private gale1AmpDepthNode: GainNode | null = null;
  private gale2AmpDepthNode: GainNode | null = null;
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
    eventBus.on('REGION_DISCOVERED', () => this.playRegionDiscovered());
    eventBus.on('KATELL_HEALED', () => this.playKatellHeal());
    eventBus.on('BRASPARTS_BELL_RUNG', () => this.playBraspartsSanctuaryBell());
    eventBus.on('RANK_UP', () => this.playRankUpFanfare());
    eventBus.on('CONSUMABLE_USED', ({ id }) => this.playConsumableUse(id));
    eventBus.on('WAYSIDE_PURIFIED', () => this.playWaysidePurified());
    eventBus.on('EXTRACTION_BANKED', () => this.playExtractionChime());
    eventBus.on('SHIPWRECKED', () => this.playHullCrack());
    eventBus.on('ROAST_DUEL_ENDED', ({ result }) =>
      this.playCrowdReaction(result === 'win' ? 'cheer' : 'groan')
    );
  }

  private bindStoreAndGestures(): void {
    if (typeof window === 'undefined' || this.listenersBound) return;
    this.listenersBound = true;

    const initial = useGameStore.getState();
    this.muted = initial.audioMuted;
    this.volume = Math.max(0, Math.min(1, initial.sfxVolume));
    this.inBattle = initial.mode === 'BATTLE_25D';

    useGameStore.subscribe((state, prevState) => {
      if (state.audioMuted !== prevState.audioMuted) {
        this.setMuted(state.audioMuted);
      }
      if (state.sfxVolume !== prevState.sfxVolume) {
        this.setVolume(state.sfxVolume);
      }
      if (state.mode !== prevState.mode) {
        this.setBattleAmbientDuck(state.mode === 'BATTLE_25D');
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

      // Stormy Atlantic & Breton countryside ambient bed balanced for studio orchestral clarity
      this.ambientGain = this.ctx.createGain();
      this.ambientGain.gain.value = this.inBattle ? 0.28 : 0.48;
      this.ambientGain.connect(this.masterGain);

      // Dedicated rain bus (lowpass + gain) so Tavern interior muffles downpour smoothly
      this.rainFilter = this.ctx.createBiquadFilter();
      this.rainFilter.type = 'lowpass';
      this.rainFilter.frequency.value = 12000;
      this.rainFilter.Q.value = 0.7;

      this.rainBusGain = this.ctx.createGain();
      this.rainBusGain.gain.value = 1.0;

      this.rainFilter.connect(this.rainBusGain);
      this.rainBusGain.connect(this.ambientGain);

      // Spatial biome sub-buses driven by setAmbienceMix(profile)
      this.coastalGain = this.ctx.createGain();
      this.coastalGain.gain.value = 0.42;
      this.coastalGain.connect(this.ambientGain);

      this.hearthGain = this.ctx.createGain();
      this.hearthGain.gain.value = 0.58;
      this.hearthGain.connect(this.ambientGain);

      this.creekGain = this.ctx.createGain();
      this.creekGain.gain.value = 0.12;
      this.creekGain.connect(this.ambientGain);

      this.bogGain = this.ctx.createGain();
      this.bogGain.gain.value = 0.0;
      this.bogGain.connect(this.ambientGain);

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
      this.setAmbienceMix(this.lastAmbience);
      this.scheduleDistantThunder();
      this.scheduleEmberCrackle();
      this.scheduleWildlifeCalls();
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
   * Bleak North Atlantic & Breton Countryside Spatial Soundscape:
   * 1. Heavy pelting Finistère rain (warm downpour + crisp mist hiss)
   * 2. Two resonant howling coastal gale wind gusts (routed via coastalGain)
   * 3. Deep crashing Atlantic surf swells (routed via coastalGain)
   * 4. Crackling Hamlet Hearth Fire (routed via hearthGain)
   * 5. Babbling Highland Creek "Ruisseau de Ker-Ys" (routed via creekGain)
   */
  private startAmbientLoops(): void {
    if (
      !this.ctx ||
      !this.ambientGain ||
      !this.coastalGain ||
      !this.hearthGain ||
      !this.creekGain ||
      !this.pinkNoiseBuffer ||
      !this.noiseBuffer
    ) {
      return;
    }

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
    rainBodyGain.connect(this.rainFilter ?? this.ambientGain);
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
    rainMistGain.connect(this.rainFilter ?? this.ambientGain);
    rainMistSrc.start(0, 1.3);

    // 2A. Resonant Howling Coastal Gale #1 (low granite-cliff moan, 220-560 Hz -> coastalGain)
    const gale1Src = this.ctx.createBufferSource();
    gale1Src.buffer = this.pinkNoiseBuffer;
    gale1Src.loop = true;

    const gale1Filter = this.ctx.createBiquadFilter();
    gale1Filter.type = 'bandpass';
    gale1Filter.frequency.value = 360;
    gale1Filter.Q.value = 3.8;

    const gale1Gain = this.ctx.createGain();
    gale1Gain.gain.value = 0.048;
    this.gale1GainNode = gale1Gain;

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
    this.gale1AmpDepthNode = gale1AmpDepth;
    gale1AmpLfo.connect(gale1AmpDepth);
    gale1AmpDepth.connect(gale1Gain.gain);

    gale1Src.connect(gale1Filter);
    gale1Filter.connect(gale1Gain);
    gale1Gain.connect(this.coastalGain);
    gale1Src.start(0, 0.7);
    gale1FreqLfo.start();
    gale1AmpLfo.start();

    // 2B. Resonant Howling Coastal Gale #2 (higher eerie sea-wind gust, 540-1080 Hz -> coastalGain)
    const gale2Src = this.ctx.createBufferSource();
    gale2Src.buffer = this.pinkNoiseBuffer;
    gale2Src.loop = true;

    const gale2Filter = this.ctx.createBiquadFilter();
    gale2Filter.type = 'bandpass';
    gale2Filter.frequency.value = 780;
    gale2Filter.Q.value = 4.6;

    const gale2Gain = this.ctx.createGain();
    gale2Gain.gain.value = 0.022;
    this.gale2GainNode = gale2Gain;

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
    this.gale2AmpDepthNode = gale2AmpDepth;
    gale2AmpLfo.connect(gale2AmpDepth);
    gale2AmpDepth.connect(gale2Gain.gain);

    gale2Src.connect(gale2Filter);
    gale2Filter.connect(gale2Gain);
    gale2Gain.connect(this.coastalGain);
    gale2Src.start(0, 2.4);
    gale2FreqLfo.start();
    gale2AmpLfo.start();

    // 3A. Deep Crashing Atlantic Surf Sub-Rumble (slow 0.11 Hz ocean swell -> coastalGain)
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
    surfSubGain.connect(this.coastalGain);

    // 3B. Frothy Atlantic Wave-Break Wash (mid-band surf foam crest -> coastalGain)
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
    surfWashGain.connect(this.coastalGain);

    surfSubSrc.start();
    surfWashSrc.start(0, 1.9);
    surfLfo.start();

    // 4. Crackling Hamlet Hearth Fire (warm roaring lowpass ~240 Hz rumble + flame breath -> hearthGain)
    const hearthLowSrc = this.ctx.createBufferSource();
    hearthLowSrc.buffer = this.pinkNoiseBuffer;
    hearthLowSrc.loop = true;

    const hearthLowFilter = this.ctx.createBiquadFilter();
    hearthLowFilter.type = 'lowpass';
    hearthLowFilter.frequency.value = 235;
    hearthLowFilter.Q.value = 0.9;

    const hearthLowGain = this.ctx.createGain();
    hearthLowGain.gain.value = 0.24;

    const fireLfoA = this.ctx.createOscillator();
    fireLfoA.type = 'sine';
    fireLfoA.frequency.value = 0.43;
    const fireLfoADepth = this.ctx.createGain();
    fireLfoADepth.gain.value = 0.065;
    fireLfoA.connect(fireLfoADepth);
    fireLfoADepth.connect(hearthLowGain.gain);

    const fireFreqLfo = this.ctx.createOscillator();
    fireFreqLfo.type = 'sine';
    fireFreqLfo.frequency.value = 0.77;
    const fireFreqDepth = this.ctx.createGain();
    fireFreqDepth.gain.value = 55;
    fireFreqLfo.connect(fireFreqDepth);
    fireFreqDepth.connect(hearthLowFilter.frequency);

    hearthLowSrc.connect(hearthLowFilter);
    hearthLowFilter.connect(hearthLowGain);
    hearthLowGain.connect(this.hearthGain);

    // Subtle mid-warmth flame lap
    const hearthMidSrc = this.ctx.createBufferSource();
    hearthMidSrc.buffer = this.pinkNoiseBuffer;
    hearthMidSrc.loop = true;

    const hearthMidBp = this.ctx.createBiquadFilter();
    hearthMidBp.type = 'bandpass';
    hearthMidBp.frequency.value = 560;
    hearthMidBp.Q.value = 1.5;

    const hearthMidGain = this.ctx.createGain();
    hearthMidGain.gain.value = 0.044;
    const fireMidDepth = this.ctx.createGain();
    fireMidDepth.gain.value = 0.018;
    fireLfoA.connect(fireMidDepth);
    fireMidDepth.connect(hearthMidGain.gain);

    hearthMidSrc.connect(hearthMidBp);
    hearthMidBp.connect(hearthMidGain);
    hearthMidGain.connect(this.hearthGain);

    hearthLowSrc.start(0, 0.4);
    hearthMidSrc.start(0, 2.8);
    fireLfoA.start();
    fireFreqLfo.start();

    // 5. Babbling Highland Creek "Ruisseau de Ker-Ys" (dual modulated bandpass 650 Hz & 1450 Hz -> creekGain)
    const creekLowSrc = this.ctx.createBufferSource();
    creekLowSrc.buffer = this.pinkNoiseBuffer;
    creekLowSrc.loop = true;

    const creekLowBp = this.ctx.createBiquadFilter();
    creekLowBp.type = 'bandpass';
    creekLowBp.frequency.value = 650;
    creekLowBp.Q.value = 1.6;

    const creekLowGain = this.ctx.createGain();
    creekLowGain.gain.value = 0.145;

    const brookLfoA = this.ctx.createOscillator();
    brookLfoA.type = 'sine';
    brookLfoA.frequency.value = 0.38;
    const brookFreqA = this.ctx.createGain();
    brookFreqA.gain.value = 160;
    brookLfoA.connect(brookFreqA);
    brookFreqA.connect(creekLowBp.frequency);

    const brookAmpA = this.ctx.createGain();
    brookAmpA.gain.value = 0.036;
    brookLfoA.connect(brookAmpA);
    brookAmpA.connect(creekLowGain.gain);

    creekLowSrc.connect(creekLowBp);
    creekLowBp.connect(creekLowGain);
    creekLowGain.connect(this.creekGain);

    // Bright sparkling brook babble (1450 Hz)
    const creekHighSrc = this.ctx.createBufferSource();
    creekHighSrc.buffer = this.noiseBuffer;
    creekHighSrc.loop = true;

    const creekHighBp = this.ctx.createBiquadFilter();
    creekHighBp.type = 'bandpass';
    creekHighBp.frequency.value = 1450;
    creekHighBp.Q.value = 2.4;

    const creekHighGain = this.ctx.createGain();
    creekHighGain.gain.value = 0.056;

    const brookLfoB = this.ctx.createOscillator();
    brookLfoB.type = 'sine';
    brookLfoB.frequency.value = 0.67;
    const brookFreqB = this.ctx.createGain();
    brookFreqB.gain.value = 360;
    brookLfoB.connect(brookFreqB);
    brookFreqB.connect(creekHighBp.frequency);

    const brookLfoC = this.ctx.createOscillator();
    brookLfoC.type = 'sine';
    brookLfoC.frequency.value = 0.94;
    const brookAmpB = this.ctx.createGain();
    brookAmpB.gain.value = 0.024;
    brookLfoC.connect(brookAmpB);
    brookAmpB.connect(creekHighGain.gain);

    creekHighSrc.connect(creekHighBp);
    creekHighBp.connect(creekHighGain);
    creekHighGain.connect(this.creekGain);

    creekLowSrc.start(0, 1.1);
    creekHighSrc.start(0, 0.5);
    brookLfoA.start();
    brookLfoB.start();
    brookLfoC.start();

    // 6. Eerie hushed Yeun Elez peat-bog low drone & distant sigh (routed via bogGain)
    if (this.bogGain) {
      const bogSubSrc = this.ctx.createBufferSource();
      bogSubSrc.buffer = this.pinkNoiseBuffer;
      bogSubSrc.loop = true;

      const bogSubLp = this.ctx.createBiquadFilter();
      bogSubLp.type = 'lowpass';
      bogSubLp.frequency.value = 115;
      bogSubLp.Q.value = 1.4;

      const bogSubGain = this.ctx.createGain();
      bogSubGain.gain.value = 0.22;

      const bogLfo = this.ctx.createOscillator();
      bogLfo.type = 'sine';
      bogLfo.frequency.value = 0.055;
      const bogFreqDepth = this.ctx.createGain();
      bogFreqDepth.gain.value = 38;
      bogLfo.connect(bogFreqDepth);
      bogFreqDepth.connect(bogSubLp.frequency);

      bogSubSrc.connect(bogSubLp);
      bogSubLp.connect(bogSubGain);
      bogSubGain.connect(this.bogGain);

      const bogSighSrc = this.ctx.createBufferSource();
      bogSighSrc.buffer = this.pinkNoiseBuffer;
      bogSighSrc.loop = true;

      const bogSighBp = this.ctx.createBiquadFilter();
      bogSighBp.type = 'bandpass';
      bogSighBp.frequency.value = 310;
      bogSighBp.Q.value = 3.2;

      const bogSighGain = this.ctx.createGain();
      bogSighGain.gain.value = 0.026;

      const bogSighAmpDepth = this.ctx.createGain();
      bogSighAmpDepth.gain.value = 0.015;
      bogLfo.connect(bogSighAmpDepth);
      bogSighAmpDepth.connect(bogSighGain.gain);

      bogSighSrc.connect(bogSighBp);
      bogSighBp.connect(bogSighGain);
      bogSighGain.connect(this.bogGain);

      bogSubSrc.start(0, 0.9);
      bogSighSrc.start(0, 3.1);
      bogLfo.start();
    }
  }

  /**
   * Smoothly mixes inland hearth fire, highland creek brook, Atlantic surf/gale,
   * Yeun Elez peat-bog drone, and muffled indoor rain from a declarative AmbienceProfile.
   * Zero world-coordinate math or allocations.
   */
  public setAmbienceMix(profile: AmbienceProfile): void {
    const insideShelter = Boolean(profile.insideShelter);
    const targetHearth = clamp01(profile.hearth);
    const targetCreek = insideShelter ? 0.0 : clamp01(profile.creek);
    const targetCoast = insideShelter ? clamp01(profile.coast) * 0.35 : Math.max(0, Math.min(1.4, profile.coast));
    const targetBog = insideShelter ? 0.0 : clamp01(profile.bog);

    this.lastAmbience = {
      hearth: targetHearth,
      creek: targetCreek,
      coast: targetCoast,
      bog: targetBog,
      insideShelter,
    };
    this.insideShelter = insideShelter;
    this.hearthLevel = targetHearth;

    if (!this.ctx || !this.hearthGain || !this.creekGain || !this.coastalGain) return;
    const now = this.ctx.currentTime;

    this.hearthGain.gain.setTargetAtTime(targetHearth, now, 0.32);
    this.creekGain.gain.setTargetAtTime(targetCreek, now, 0.35);
    if (this.bogGain) {
      this.bogGain.gain.setTargetAtTime(targetBog, now, 0.45);
    }
    this.applyRainAndWindLevels(insideShelter);
  }

  private applyRainAndWindLevels(insideShelter: boolean): void {
    if (!this.ctx) return;
    const now = this.ctx.currentTime;
    const rainAmt = clamp01(this.weatherRainIntensity);
    const windAmt = clamp01(this.weatherWindStrength);
    const targetBog = this.lastAmbience.bog;

    const outdoorFreq = Math.max(
      1200,
      Math.min(12000, 2400 + rainAmt * 9600 - targetBog * 4800)
    );
    const outdoorGain =
      (rainAmt < 0.01 ? 0.0 : Math.max(0.02, rainAmt * 1.32)) *
      (targetBog > 0.01 ? 1.0 - targetBog * 0.18 : 1.0);

    const targetRainFreq = insideShelter ? 440 : outdoorFreq;
    const targetRainGain = insideShelter ? rainAmt * 0.24 : outdoorGain;

    if (this.rainFilter && this.rainBusGain) {
      this.rainFilter.frequency.setTargetAtTime(targetRainFreq, now, 0.32);
      this.rainBusGain.gain.setTargetAtTime(targetRainGain, now, 0.32);
    }

    const windShelterMult = insideShelter ? 0.42 : 1.0;
    if (this.gale1GainNode) {
      this.gale1GainNode.gain.setTargetAtTime(
        (0.012 + windAmt * 0.072) * windShelterMult,
        now,
        0.4
      );
    }
    if (this.gale1AmpDepthNode) {
      this.gale1AmpDepthNode.gain.setTargetAtTime(
        (0.006 + windAmt * 0.044) * windShelterMult,
        now,
        0.4
      );
    }
    if (this.gale2GainNode) {
      this.gale2GainNode.gain.setTargetAtTime(
        (0.005 + windAmt * 0.040) * windShelterMult,
        now,
        0.4
      );
    }
    if (this.gale2AmpDepthNode) {
      this.gale2AmpDepthNode.gain.setTargetAtTime(
        (0.003 + windAmt * 0.026) * windShelterMult,
        now,
        0.4
      );
    }
    if (this.coastalGain) {
      const coastTarget = this.lastAmbience.coast * (0.76 + windAmt * 0.44);
      this.coastalGain.gain.setTargetAtTime(coastTarget, now, 0.38);
    }
  }

  /**
   * Modulates live rain intensity, coastal wind howl, indoor muffling,
   * and day/night seagull activity from evaluateAtmosphere().
   */
  public setAtmosphereAudio(params: {
    rainIntensity: number;
    windStrength: number;
    nightFactor: number;
    seagullActivity: number;
    insideShelter: boolean;
  }): void {
    this.weatherRainIntensity = clamp01(params.rainIntensity);
    this.weatherWindStrength = clamp01(params.windStrength);
    this.nightFactor = clamp01(params.nightFactor);
    this.seagullActivity = clamp01(params.seagullActivity);
    this.insideShelter = Boolean(params.insideShelter);
    this.applyRainAndWindLevels(this.insideShelter);
  }

  /**
   * Subtle distant Finistère bird calls every 8-15s when outdoors and unmuted:
   * - Inland (coast < 0.5): misty 2-pulse Breton crow caw (bandpass sweep 780 -> 540 Hz)
   * - Coastal (coast >= 0.5): distant Atlantic seagull cry (1420 -> 1780 -> 1120 Hz)
   */
  private scheduleWildlifeCalls(): void {
    if (typeof window === 'undefined') return;
    if (this.wildlifeTimer !== null) {
      window.clearTimeout(this.wildlifeTimer);
    }

    const delayMs = 8000 + Math.random() * 7000;
    this.wildlifeTimer = window.setTimeout(() => {
      this.playWildlifeCall();
      this.scheduleWildlifeCalls();
    }, delayMs);
  }

  private playWildlifeCall(): void {
    if (!this.ctx || !this.sfxGain || !this.pinkNoiseBuffer) return;
    if (this.ctx.state !== 'running' || this.muted || this.insideShelter || this.inBattle) return;

    const coastProx = this.lastAmbience.coast;
    const now = this.ctx.currentTime;

    if (coastProx < 0.5) {
      if (this.nightFactor > 0.78 && Math.random() < 0.78) return;
      // Distant misty 2-pulse Breton crow caw (780 -> 540 Hz raspy bandpass sweep, vol 0.028)
      const pulses = Math.random() < 0.25 ? 1 : 2;
      for (let i = 0; i < pulses; i++) {
        const t = now + i * (0.29 + Math.random() * 0.07);
        const dur = 0.21 + Math.random() * 0.06;

        const src = this.ctx.createBufferSource();
        src.buffer = this.pinkNoiseBuffer;

        const osc = this.ctx.createOscillator();
        osc.type = 'sawtooth';
        osc.frequency.setValueAtTime(760 + Math.random() * 55, t);
        osc.frequency.exponentialRampToValueAtTime(520 + Math.random() * 40, t + dur);

        const bp = this.ctx.createBiquadFilter();
        bp.type = 'bandpass';
        bp.Q.value = 4.2;
        bp.frequency.setValueAtTime(780, t);
        bp.frequency.exponentialRampToValueAtTime(540, t + dur);

        const noiseMix = this.ctx.createGain();
        noiseMix.gain.value = 0.72;
        const oscMix = this.ctx.createGain();
        oscMix.gain.value = 0.28;

        const env = this.ctx.createGain();
        env.gain.setValueAtTime(0.0004, t);
        env.gain.linearRampToValueAtTime(0.028, t + 0.032);
        env.gain.exponentialRampToValueAtTime(0.016, t + dur * 0.68);
        env.gain.exponentialRampToValueAtTime(0.0004, t + dur);

        src.connect(noiseMix);
        osc.connect(oscMix);
        noiseMix.connect(bp);
        oscMix.connect(bp);
        bp.connect(env);
        env.connect(this.sfxGain);
        if (this.sfxReverbSend) env.connect(this.sfxReverbSend);

        src.start(t, Math.random() * 2.5);
        osc.start(t);
        src.stop(t + dur + 0.04);
        osc.stop(t + dur + 0.04);
      }
    } else {
      // Quiet seagulls at night and during heavy squalls; active during bright days
      if (this.nightFactor > 0.72 || this.seagullActivity < 0.08) return;
      if (Math.random() > this.seagullActivity) return;
      const callGain = 0.026 * (0.52 + 0.48 * this.seagullActivity);

      // Distant Atlantic seagull cry (1420 -> 1780 -> 1120 Hz)
      const dur = 0.56 + Math.random() * 0.16;
      const osc = this.ctx.createOscillator();
      osc.type = 'triangle';
      const jitter = 0.94 + Math.random() * 0.12;
      osc.frequency.setValueAtTime(1420 * jitter, now);
      osc.frequency.exponentialRampToValueAtTime(1780 * jitter, now + dur * 0.28);
      osc.frequency.exponentialRampToValueAtTime(1120 * jitter, now + dur);

      const bp = this.ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.Q.value = 3.6;
      bp.frequency.setValueAtTime(1500 * jitter, now);
      bp.frequency.exponentialRampToValueAtTime(1180 * jitter, now + dur);

      const breath = this.ctx.createBufferSource();
      breath.buffer = this.pinkNoiseBuffer;
      const bGain = this.ctx.createGain();
      bGain.gain.value = 0.18;

      const env = this.ctx.createGain();
      env.gain.setValueAtTime(0.0004, now);
      env.gain.linearRampToValueAtTime(callGain, now + 0.065);
      env.gain.exponentialRampToValueAtTime(callGain * 0.58, now + dur * 0.55);
      env.gain.exponentialRampToValueAtTime(0.0004, now + dur);

      osc.connect(bp);
      breath.connect(bGain);
      bGain.connect(bp);
      bp.connect(env);
      env.connect(this.sfxGain);
      if (this.sfxReverbSend) env.connect(this.sfxReverbSend);

      osc.start(now);
      breath.start(now, Math.random() * 2.5);
      osc.stop(now + dur + 0.05);
      breath.stop(now + dur + 0.05);
    }
  }

  /**
   * Organic randomized wood-hearth ember crackle pops (micro bandpass impulses routed via hearthGain).
   */
  private scheduleEmberCrackle(): void {
    if (typeof window === 'undefined') return;
    if (this.emberTimer !== null) {
      window.clearTimeout(this.emberTimer);
    }

    const delayMs = 260 + Math.random() * 820;
    this.emberTimer = window.setTimeout(() => {
      this.playEmberPop();
      this.scheduleEmberCrackle();
    }, delayMs);
  }

  private playEmberPop(): void {
    if (!this.ctx || !this.hearthGain || !this.noiseBuffer) return;
    if (this.ctx.state !== 'running' || this.muted || this.hearthLevel < 0.04) return;

    const now = this.ctx.currentTime;
    const count = Math.random() < 0.32 ? 2 : 1;

    for (let i = 0; i < count; i++) {
      const t = now + i * (0.025 + Math.random() * 0.045);
      const dur = 0.006 + Math.random() * 0.011;

      const src = this.ctx.createBufferSource();
      src.buffer = this.noiseBuffer;

      const bp = this.ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.value = 2400 + Math.random() * 3200;
      bp.Q.value = 3.2;

      const g = this.ctx.createGain();
      const peak = 0.07 + Math.random() * 0.11;
      g.gain.setValueAtTime(0.0005, t);
      g.gain.linearRampToValueAtTime(peak, t + 0.0018);
      g.gain.exponentialRampToValueAtTime(0.0005, t + dur);

      src.connect(bp);
      bp.connect(g);
      g.connect(this.hearthGain);
      src.start(t, Math.random() * 2.5);
      src.stop(t + dur + 0.006);
    }
  }

  /**
   * Rare distant low rolling North Atlantic storm thunder every ~22-35 seconds during storms.
   */
  private scheduleDistantThunder(): void {
    if (typeof window === 'undefined') return;
    if (this.thunderTimer !== null) {
      window.clearTimeout(this.thunderTimer);
    }

    const delayMs = 22000 + Math.random() * 13000;
    this.thunderTimer = window.setTimeout(() => {
      if (this.weatherRainIntensity >= 0.72) {
        this.playDistantThunder();
      }
      this.scheduleDistantThunder();
    }, delayMs);
  }

  public playDistantThunder(): void {
    if (!this.initialized || !this.ctx || !this.ambientGain || !this.pinkNoiseBuffer) return;
    if (this.ctx.state !== 'running' || this.muted || this.volume <= 0.001) return;

    const now = this.ctx.currentTime;
    const totalDur = 4.8 + Math.random() * 2.0;
    const shelterMult = this.insideShelter ? 0.48 : 1.0;

    // Subtle crisp distant lightning crack when outdoors
    if (!this.insideShelter && this.noiseBuffer && this.sfxGain) {
      const crackDur = 0.24;
      const crackSrc = this.ctx.createBufferSource();
      crackSrc.buffer = this.noiseBuffer;

      const crackBp = this.ctx.createBiquadFilter();
      crackBp.type = 'bandpass';
      crackBp.frequency.setValueAtTime(1650, now);
      crackBp.frequency.exponentialRampToValueAtTime(340, now + crackDur);
      crackBp.Q.value = 1.2;

      const crackGain = this.ctx.createGain();
      crackGain.gain.setValueAtTime(0.0002, now);
      crackGain.gain.linearRampToValueAtTime(0.075, now + 0.015);
      crackGain.gain.exponentialRampToValueAtTime(0.0002, now + crackDur);

      crackSrc.connect(crackBp);
      crackBp.connect(crackGain);
      crackGain.connect(this.ambientGain);
      crackSrc.start(now, Math.random() * 1.5);
      crackSrc.stop(now + crackDur + 0.04);
    }

    // Distant muffled initial rumble + 2 secondary rolling cloud echoes
    const rolls = [
      { offset: 0.04, peak: 0.28 * shelterMult, cut: 195, dur: totalDur * 0.72 },
      { offset: 0.68 + Math.random() * 0.35, peak: 0.21 * shelterMult, cut: 135, dur: totalDur * 0.75 },
      { offset: 1.58 + Math.random() * 0.45, peak: 0.14 * shelterMult, cut: 95, dur: totalDur * 0.65 },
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

  /**
   * Subtle deep hollow atmospheric Dark Souls-style stone-whoosh chime on Region Discovery.
   */
  public playRegionDiscovered(): void {
    const ctx = this.ensureReady();
    if (!ctx || !this.sfxGain || !this.pinkNoiseBuffer) return;

    const now = ctx.currentTime;

    // 1. Hollow airy stone-cavern whoosh swell
    const whoosh = ctx.createBufferSource();
    whoosh.buffer = this.pinkNoiseBuffer;

    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.Q.value = 3.2;
    bp.frequency.setValueAtTime(460, now);
    bp.frequency.exponentialRampToValueAtTime(195, now + 1.35);

    const wGain = ctx.createGain();
    wGain.gain.setValueAtTime(0.0005, now);
    wGain.gain.linearRampToValueAtTime(0.18, now + 0.24);
    wGain.gain.exponentialRampToValueAtTime(0.0005, now + 1.5);

    whoosh.connect(bp);
    bp.connect(wGain);
    wGain.connect(this.sfxGain);
    if (this.sfxReverbSend) wGain.connect(this.sfxReverbSend);
    whoosh.start(now, Math.random() * 2.0);
    whoosh.stop(now + 1.55);

    // 2. Deep hollow stone resonance (D2 -> D2 soft bloom)
    const stone = ctx.createOscillator();
    stone.type = 'sine';
    stone.frequency.setValueAtTime(75.5, now);
    stone.frequency.exponentialRampToValueAtTime(73.42, now + 1.6);

    const sGain = ctx.createGain();
    sGain.gain.setValueAtTime(0.0005, now);
    sGain.gain.linearRampToValueAtTime(0.24, now + 0.18);
    sGain.gain.exponentialRampToValueAtTime(0.0005, now + 1.85);

    stone.connect(sGain);
    sGain.connect(this.sfxGain);
    if (this.sfxReverbSend) sGain.connect(this.sfxReverbSend);
    stone.start(now);
    stone.stop(now + 1.9);

    // 3. Distant hushed open-fifth chime (D4 + A4)
    [293.66, 440.0].forEach((freq, idx) => {
      const t = now + 0.08 + idx * 0.09;
      const osc = ctx.createOscillator();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, t);

      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0005, t);
      g.gain.linearRampToValueAtTime(idx === 0 ? 0.1 : 0.075, t + 0.08);
      g.gain.exponentialRampToValueAtTime(0.0005, t + 1.75);

      osc.connect(g);
      g.connect(this.sfxGain!);
      if (this.sfxReverbSend) g.connect(this.sfxReverbSend);
      osc.start(t);
      osc.stop(t + 1.8);
    });
  }

  /**
   * Soothing warm Breton herbal harp chord when healed by Katell la Guérisseuse.
   */
  public playKatellHeal(): void {
    const ctx = this.ensureReady();
    if (!ctx || !this.sfxGain) return;

    const now = ctx.currentTime;
    // Warm D-major9 Celtic harp roll (D4, F#4, A4, B4, D5, E5)
    const harpNotes = [293.66, 369.99, 440.0, 493.88, 587.33, 659.25];

    harpNotes.forEach((freq, idx) => {
      const t = now + idx * 0.064;
      const decay = 1.65;

      const fund = ctx.createOscillator();
      fund.type = 'sine';
      fund.frequency.setValueAtTime(freq, t);

      const harm = ctx.createOscillator();
      harm.type = 'triangle';
      harm.frequency.setValueAtTime(freq * 2, t);

      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.setValueAtTime(Math.min(2800, freq * 5), t);
      lp.frequency.exponentialRampToValueAtTime(Math.max(480, freq * 1.8), t + 0.45);

      const gFund = ctx.createGain();
      gFund.gain.value = 0.78;
      const gHarm = ctx.createGain();
      gHarm.gain.value = 0.22;

      const env = ctx.createGain();
      env.gain.setValueAtTime(0.0005, t);
      env.gain.linearRampToValueAtTime(0.15, t + 0.012);
      env.gain.exponentialRampToValueAtTime(0.05, t + 0.45);
      env.gain.exponentialRampToValueAtTime(0.0005, t + decay);

      fund.connect(gFund);
      harm.connect(gHarm);
      gFund.connect(lp);
      gHarm.connect(lp);
      lp.connect(env);
      env.connect(this.sfxGain!);
      if (this.sfxReverbSend) env.connect(this.sfxReverbSend);

      fund.start(t);
      harm.start(t);
      fund.stop(t + decay + 0.05);
      harm.stop(t + decay + 0.05);
    });
  }

  /**
   * Three solemn Breton cathedral bronze-bell tolls spaced 0.0s, 1.35s, 2.75s
   * with a warm open-fifth choir harmonic blossoming into cliffside reverb.
   */
  public playBraspartsSanctuaryBell(): void {
    const ctx = this.ensureReady();
    if (!ctx || !this.sfxGain) return;

    const now = ctx.currentTime;
    const tollOffsets = [0.0, 1.35, 2.75];
    const bellBase = 146.83; // D3 deep bronze sanctuary bell

    tollOffsets.forEach((offset, tollIdx) => {
      const t = now + offset;
      const strength = tollIdx === 2 ? 1.12 : tollIdx === 1 ? 1.0 : 0.94;
      const decayScale = tollIdx === 2 ? 1.32 : 1.0;

      // Sub-harmonic air displacement under the bronze strike
      const sub = ctx.createOscillator();
      sub.type = 'sine';
      sub.frequency.setValueAtTime(73.42, t);
      sub.frequency.exponentialRampToValueAtTime(64, t + 1.8 * decayScale);

      const subGain = ctx.createGain();
      subGain.gain.setValueAtTime(0.0005, t);
      subGain.gain.linearRampToValueAtTime(0.28 * strength, t + 0.025);
      subGain.gain.exponentialRampToValueAtTime(0.0005, t + 2.2 * decayScale);

      sub.connect(subGain);
      subGain.connect(this.sfxGain!);
      if (this.sfxReverbSend) subGain.connect(this.sfxReverbSend);
      sub.start(t);
      sub.stop(t + 2.3 * decayScale);

      // Bronze cathedral partials
      BRONZE_BELL_PARTIALS.forEach(([ratio, amp, decay]) => {
        const osc = ctx.createOscillator();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(bellBase * ratio, t);

        const g = ctx.createGain();
        const peak = amp * 0.44 * strength;
        const partialDecay = decay * decayScale;
        g.gain.setValueAtTime(0.0005, t);
        g.gain.linearRampToValueAtTime(peak, t + 0.018);
        g.gain.exponentialRampToValueAtTime(0.0005, t + partialDecay);

        osc.connect(g);
        g.connect(this.sfxGain!);
        if (this.sfxReverbSend) g.connect(this.sfxReverbSend);
        osc.start(t);
        osc.stop(t + partialDecay + 0.08);
      });
    });

    // Warm open-fifth sanctuary choir harmonic (D3, A3, D4, A4) sent into reverb
    const choirFreqs = [146.83, 220.0, 293.66, 440.0];
    const choirFilter = ctx.createBiquadFilter();
    choirFilter.type = 'bandpass';
    choirFilter.frequency.setValueAtTime(420, now + 0.25);
    choirFilter.frequency.exponentialRampToValueAtTime(760, now + 3.2);
    choirFilter.Q.value = 2.8;

    const choirGain = ctx.createGain();
    choirGain.gain.setValueAtTime(0.0005, now + 0.22);
    choirGain.gain.linearRampToValueAtTime(0.22, now + 1.45);
    choirGain.gain.exponentialRampToValueAtTime(0.08, now + 4.4);
    choirGain.gain.exponentialRampToValueAtTime(0.0005, now + 6.4);

    choirFilter.connect(choirGain);
    choirGain.connect(this.sfxGain);
    if (this.sfxReverbSend) choirGain.connect(this.sfxReverbSend);

    choirFreqs.forEach((freq, idx) => {
      const t = now + 0.22 + idx * 0.08;
      const osc = ctx.createOscillator();
      osc.type = idx % 2 === 0 ? 'sawtooth' : 'triangle';
      osc.frequency.setValueAtTime(freq, t);
      osc.detune.setValueAtTime((idx % 2 === 0 ? 1 : -1) * 4.2, t);

      const g = ctx.createGain();
      g.gain.value = idx === 0 ? 0.28 : 0.2;
      osc.connect(g);
      g.connect(choirFilter);
      osc.start(t);
      osc.stop(now + 6.5);
    });
  }

  /**
   * Muffled rope creak + dead bronze clunk when pulling the Brasparts bell before all 3 seals are broken.
   */
  public playMutedBellCreak(): void {
    const ctx = this.ensureReady();
    if (!ctx || !this.sfxGain || !this.pinkNoiseBuffer) return;

    const now = ctx.currentTime;

    // 1. Dry hemp-rope & iron-yoke creak
    const creakOsc = ctx.createOscillator();
    creakOsc.type = 'sawtooth';
    creakOsc.frequency.setValueAtTime(280, now);
    creakOsc.frequency.exponentialRampToValueAtTime(165, now + 0.28);

    const creakBp = ctx.createBiquadFilter();
    creakBp.type = 'bandpass';
    creakBp.frequency.value = 510;
    creakBp.Q.value = 5.5;

    const creakGain = ctx.createGain();
    creakGain.gain.setValueAtTime(0.0005, now);
    creakGain.gain.linearRampToValueAtTime(0.09, now + 0.04);
    creakGain.gain.exponentialRampToValueAtTime(0.0005, now + 0.3);

    creakOsc.connect(creakBp);
    creakBp.connect(creakGain);
    creakGain.connect(this.sfxGain);
    creakOsc.start(now);
    creakOsc.stop(now + 0.32);

    // 2. Dull muted bronze thud (heavily lowpassed)
    const thud = ctx.createOscillator();
    thud.type = 'triangle';
    thud.frequency.setValueAtTime(146.83, now + 0.14);
    thud.frequency.exponentialRampToValueAtTime(118, now + 0.65);

    const thudLp = ctx.createBiquadFilter();
    thudLp.type = 'lowpass';
    thudLp.frequency.value = 260;

    const thudGain = ctx.createGain();
    thudGain.gain.setValueAtTime(0.0005, now + 0.14);
    thudGain.gain.linearRampToValueAtTime(0.18, now + 0.165);
    thudGain.gain.exponentialRampToValueAtTime(0.0005, now + 0.72);

    thud.connect(thudLp);
    thudLp.connect(thudGain);
    thudGain.connect(this.sfxGain);
    if (this.sfxReverbSend) thudGain.connect(this.sfxReverbSend);
    thud.start(now + 0.14);
    thud.stop(now + 0.76);
  }

  /**
   * Taut amber clockwork/bowed-iron feint hitch cue when an enemy pauses mid-windup.
   */
  public playFeintStutterCue(): void {
    const ctx = this.ensureReady();
    if (!ctx || !this.sfxGain) return;

    const now = ctx.currentTime;
    // Two tight ascending iron-string tension ticks
    [0, 0.085].forEach((offset, idx) => {
      const t = now + offset;
      const osc = ctx.createOscillator();
      osc.type = 'triangle';
      const base = idx === 0 ? 310 : 415;
      osc.frequency.setValueAtTime(base, t);
      osc.frequency.exponentialRampToValueAtTime(base * 0.72, t + 0.07);

      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.value = idx === 0 ? 820 : 1080;
      bp.Q.value = 4.2;

      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0005, t);
      g.gain.linearRampToValueAtTime(0.24, t + 0.008);
      g.gain.exponentialRampToValueAtTime(0.0005, t + 0.095);

      osc.connect(bp);
      bp.connect(g);
      g.connect(this.sfxGain!);
      if (this.sfxReverbSend) g.connect(this.sfxReverbSend);
      osc.start(t);
      osc.stop(t + 0.11);
    });
  }

  /**
   * Crisp flash snap fired right as the parry/dodge sweet-spot opens.
   */
  public playStrikeImpactCue(isCrimson = false): void {
    const ctx = this.ensureReady();
    if (!ctx || !this.sfxGain || !this.noiseBuffer) return;

    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    osc.type = isCrimson ? 'sawtooth' : 'sine';
    osc.frequency.setValueAtTime(isCrimson ? 235 : 980, now);
    osc.frequency.exponentialRampToValueAtTime(isCrimson ? 92 : 1480, now + 0.08);

    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0005, now);
    g.gain.linearRampToValueAtTime(isCrimson ? 0.22 : 0.19, now + 0.005);
    g.gain.exponentialRampToValueAtTime(0.0005, now + 0.11);

    osc.connect(g);
    g.connect(this.sfxGain);
    osc.start(now);
    osc.stop(now + 0.12);

    const snap = ctx.createBufferSource();
    snap.buffer = this.noiseBuffer;
    const hp = ctx.createBiquadFilter();
    hp.type = 'bandpass';
    hp.frequency.value = isCrimson ? 1200 : 3200;
    hp.Q.value = 2.4;
    const sGain = ctx.createGain();
    sGain.gain.setValueAtTime(0.0005, now);
    sGain.gain.linearRampToValueAtTime(0.14, now + 0.003);
    sGain.gain.exponentialRampToValueAtTime(0.0005, now + 0.065);
    snap.connect(hp);
    hp.connect(sGain);
    sGain.connect(this.sfxGain);
    snap.start(now);
    snap.stop(now + 0.075);
  }

  /**
   * Distinct WebAudio SFX for Breton consumables (Cidre, Baume, Huile, Sel d'Iroise).
   */
  public playConsumableUse(id: string): void {
    const ctx = this.ensureReady();
    if (!ctx || !this.sfxGain) return;
    const now = ctx.currentTime;

    if (id === 'cidre_ker_ys') {
      // Warm cork pop + gentle amber D5/F#5 sip chime
      const pop = ctx.createOscillator();
      pop.type = 'sine';
      pop.frequency.setValueAtTime(240, now);
      pop.frequency.exponentialRampToValueAtTime(520, now + 0.045);
      const pg = ctx.createGain();
      pg.gain.setValueAtTime(0.0005, now);
      pg.gain.linearRampToValueAtTime(0.22, now + 0.008);
      pg.gain.exponentialRampToValueAtTime(0.0005, now + 0.075);
      pop.connect(pg);
      pg.connect(this.sfxGain);
      pop.start(now);
      pop.stop(now + 0.085);

      [587.33, 739.99, 880.0].forEach((freq, idx) => {
        const t = now + 0.06 + idx * 0.055;
        const o = ctx.createOscillator();
        o.type = 'triangle';
        o.frequency.setValueAtTime(freq, t);
        const og = ctx.createGain();
        og.gain.setValueAtTime(0.0005, t);
        og.gain.linearRampToValueAtTime(0.11, t + 0.014);
        og.gain.exponentialRampToValueAtTime(0.0005, t + 0.42);
        o.connect(og);
        og.connect(this.sfxGain!);
        if (this.sfxReverbSend) og.connect(this.sfxReverbSend);
        o.start(t);
        o.stop(t + 0.45);
      });
    } else if (id === 'baume_tourbe') {
      // Soft cleansing herbal shimmer (A4 -> D5 -> E5)
      [440, 587.33, 659.25].forEach((freq, idx) => {
        const t = now + idx * 0.05;
        const o = ctx.createOscillator();
        o.type = 'sine';
        o.frequency.setValueAtTime(freq, t);
        const og = ctx.createGain();
        og.gain.setValueAtTime(0.0005, t);
        og.gain.linearRampToValueAtTime(0.12, t + 0.05);
        og.gain.exponentialRampToValueAtTime(0.0005, t + 0.65);
        o.connect(og);
        og.connect(this.sfxGain!);
        if (this.sfxReverbSend) og.connect(this.sfxReverbSend);
        o.start(t);
        o.stop(t + 0.7);
      });
    } else if (id === 'huile_lanterne') {
      // Bright wick flare + rising cyan harmonic
      if (this.pinkNoiseBuffer) {
        const flare = ctx.createBufferSource();
        flare.buffer = this.pinkNoiseBuffer;
        const bp = ctx.createBiquadFilter();
        bp.type = 'bandpass';
        bp.frequency.setValueAtTime(650, now);
        bp.frequency.exponentialRampToValueAtTime(2400, now + 0.22);
        bp.Q.value = 1.8;
        const fg = ctx.createGain();
        fg.gain.setValueAtTime(0.0005, now);
        fg.gain.linearRampToValueAtTime(0.18, now + 0.03);
        fg.gain.exponentialRampToValueAtTime(0.0005, now + 0.36);
        flare.connect(bp);
        bp.connect(fg);
        fg.connect(this.sfxGain);
        if (this.sfxReverbSend) fg.connect(this.sfxReverbSend);
        flare.start(now);
        flare.stop(now + 0.38);
      }
      const chime = ctx.createOscillator();
      chime.type = 'sine';
      chime.frequency.setValueAtTime(587.33, now + 0.04);
      chime.frequency.exponentialRampToValueAtTime(1174.66, now + 0.28);
      const cg = ctx.createGain();
      cg.gain.setValueAtTime(0.0005, now + 0.04);
      cg.gain.linearRampToValueAtTime(0.13, now + 0.07);
      cg.gain.exponentialRampToValueAtTime(0.0005, now + 0.55);
      chime.connect(cg);
      cg.connect(this.sfxGain);
      if (this.sfxReverbSend) cg.connect(this.sfxReverbSend);
      chime.start(now + 0.04);
      chime.stop(now + 0.58);
    } else {
      // `sel_iroise`: crisp crystalline salt crackle & bright shard ping
      if (this.noiseBuffer) {
        const crack = ctx.createBufferSource();
        crack.buffer = this.noiseBuffer;
        const hp = ctx.createBiquadFilter();
        hp.type = 'highpass';
        hp.frequency.value = 2600;
        const cg = ctx.createGain();
        cg.gain.setValueAtTime(0.0005, now);
        cg.gain.linearRampToValueAtTime(0.2, now + 0.008);
        cg.gain.exponentialRampToValueAtTime(0.0005, now + 0.22);
        crack.connect(hp);
        hp.connect(cg);
        cg.connect(this.sfxGain);
        if (this.sfxReverbSend) cg.connect(this.sfxReverbSend);
        crack.start(now);
        crack.stop(now + 0.24);
      }
      [1046.5, 1318.5, 1567.98].forEach((freq, idx) => {
        const t = now + idx * 0.03;
        const o = ctx.createOscillator();
        o.type = 'triangle';
        o.frequency.setValueAtTime(freq, t);
        const og = ctx.createGain();
        og.gain.setValueAtTime(0.0005, t);
        og.gain.linearRampToValueAtTime(0.1, t + 0.006);
        og.gain.exponentialRampToValueAtTime(0.0005, t + 0.35);
        o.connect(og);
        og.connect(this.sfxGain!);
        if (this.sfxReverbSend) og.connect(this.sfxReverbSend);
        o.start(t);
        o.stop(t + 0.38);
      });
    }
  }

  /**
   * Uplifting Breton open-fifth horn & Celtic bell triad fanfare on Rank-Up.
   */
  public playRankUpFanfare(): void {
    const ctx = this.ensureReady();
    if (!ctx || !this.sfxGain) return;
    const now = ctx.currentTime;

    // Warm D-major triad arpeggio (D4, A4, D5, F#5, A5)
    const notes = [293.66, 440.0, 587.33, 739.99, 880.0];
    notes.forEach((freq, idx) => {
      const t = now + idx * 0.085;
      const o1 = ctx.createOscillator();
      o1.type = 'triangle';
      o1.frequency.setValueAtTime(freq, t);

      const o2 = ctx.createOscillator();
      o2.type = 'sine';
      o2.frequency.setValueAtTime(freq * 2, t);

      const g1 = ctx.createGain();
      g1.gain.value = 0.72;
      const g2 = ctx.createGain();
      g2.gain.value = 0.24;

      const env = ctx.createGain();
      env.gain.setValueAtTime(0.0005, t);
      env.gain.linearRampToValueAtTime(idx === notes.length - 1 ? 0.19 : 0.15, t + 0.02);
      env.gain.exponentialRampToValueAtTime(0.0005, t + (idx === notes.length - 1 ? 1.8 : 1.1));

      o1.connect(g1);
      o2.connect(g2);
      g1.connect(env);
      g2.connect(env);
      env.connect(this.sfxGain!);
      if (this.sfxReverbSend) env.connect(this.sfxReverbSend);
      o1.start(t);
      o2.start(t);
      o1.stop(t + 1.85);
      o2.stop(t + 1.85);
    });
  }

  /**
   * Serene stone resonance + ascending chimes when a wayside cursed stone/dolmen is purified.
   */
  public playWaysidePurified(): void {
    const ctx = this.ensureReady();
    if (!ctx || !this.sfxGain) return;
    const now = ctx.currentTime;

    const stone = ctx.createOscillator();
    stone.type = 'sine';
    stone.frequency.setValueAtTime(146.83, now);
    stone.frequency.exponentialRampToValueAtTime(110.0, now + 0.9);
    const sg = ctx.createGain();
    sg.gain.setValueAtTime(0.0005, now);
    sg.gain.linearRampToValueAtTime(0.18, now + 0.06);
    sg.gain.exponentialRampToValueAtTime(0.0005, now + 1.1);
    stone.connect(sg);
    sg.connect(this.sfxGain);
    if (this.sfxReverbSend) sg.connect(this.sfxReverbSend);
    stone.start(now);
    stone.stop(now + 1.15);

    [392.0, 493.88, 587.33, 783.99].forEach((freq, idx) => {
      const t = now + 0.07 + idx * 0.07;
      const o = ctx.createOscillator();
      o.type = 'sine';
      o.frequency.setValueAtTime(freq, t);
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0005, t);
      g.gain.linearRampToValueAtTime(0.12, t + 0.015);
      g.gain.exponentialRampToValueAtTime(0.0005, t + 0.95);
      o.connect(g);
      g.connect(this.sfxGain!);
      if (this.sfxReverbSend) g.connect(this.sfxReverbSend);
      o.start(t);
      o.stop(t + 1.0);
    });
  }

  private registeredVoiceClips = new Map<string, string>();
  private voiceBufferCache = new Map<string, AudioBuffer>();

  /**
   * Registers an optional drop-in voice clip URL (e.g. from public/audio/voices/)
   * so `playVoiceClip(clipId)` never issues blind 404 requests.
   */
  public registerVoiceClip(clipId: string, url: string): void {
    this.registeredVoiceClips.set(clipId, url);
  }

  /**
   * Optional voice clip playback hook for future Breton/French voice recordings.
   * Returns `false` silently (zero 404s) when no clip is registered for `clipId`.
   */
  public async playVoiceClip(clipId: string): Promise<boolean> {
    const url = this.registeredVoiceClips.get(clipId);
    if (!url) return false;
    const ctx = this.ensureReady();
    if (!ctx || !this.sfxGain) return false;
    try {
      let buf = this.voiceBufferCache.get(clipId);
      if (!buf) {
        const resp = await fetch(url);
        if (!resp.ok) return false;
        const arr = await resp.arrayBuffer();
        if (arr.byteLength === 0) return false;
        buf = await ctx.decodeAudioData(arr.slice(0));
        this.voiceBufferCache.set(clipId, buf);
      }
      const src = ctx.createBufferSource();
      src.buffer = buf;
      const g = ctx.createGain();
      g.gain.value = 0.85;
      src.connect(g);
      g.connect(this.sfxGain);
      src.start(ctx.currentTime);
      return true;
    } catch {
      return false;
    }
  }

  /**
   * Stylized diegetic character audio motifs (zero robotic TTS):
   * - `katell`: warm Breton harp arpeggio + gentle hearth ember sigh
   * - `yann`: weathered low brass/horn harmonic + salt sea-wind breath grunt
   * - `ronan`: hushed cloister bell chime + soft fifth resonance
   * - `sonneur`: hollow resonant abyssal bronze-bell vocal swell
   */
  public playCharacterMotif(
    speaker: CharacterSpeakerId,
    mood: CharacterMotifMood = 'calm'
  ): void {
    const ctx = this.ensureReady();
    if (!ctx || !this.sfxGain) return;
    const now = ctx.currentTime;

    if (speaker === 'katell') {
      const notes =
        mood === 'ominous'
          ? [329.63, 392.0, 440.0]
          : mood === 'intense'
            ? [392.0, 493.88, 587.33]
            : [293.66, 392.0, 440.0];
      notes.forEach((freq, idx) => {
        const t = now + idx * 0.068;
        const o = ctx.createOscillator();
        o.type = 'triangle';
        o.frequency.setValueAtTime(freq, t);
        const lp = ctx.createBiquadFilter();
        lp.type = 'lowpass';
        lp.frequency.value = mood === 'ominous' ? 1200 : 2100;
        const g = ctx.createGain();
        g.gain.setValueAtTime(0.0005, t);
        g.gain.linearRampToValueAtTime(0.11, t + 0.012);
        g.gain.exponentialRampToValueAtTime(0.0005, t + 0.52);
        o.connect(lp);
        lp.connect(g);
        g.connect(this.sfxGain!);
        if (this.sfxReverbSend) g.connect(this.sfxReverbSend);
        o.start(t);
        o.stop(t + 0.56);
      });
      if (this.pinkNoiseBuffer) {
        const sigh = ctx.createBufferSource();
        sigh.buffer = this.pinkNoiseBuffer;
        const bp = ctx.createBiquadFilter();
        bp.type = 'bandpass';
        bp.frequency.setValueAtTime(520, now);
        bp.frequency.exponentialRampToValueAtTime(340, now + 0.28);
        bp.Q.value = 2.6;
        const sg = ctx.createGain();
        sg.gain.setValueAtTime(0.0005, now);
        sg.gain.linearRampToValueAtTime(0.055, now + 0.05);
        sg.gain.exponentialRampToValueAtTime(0.0005, now + 0.32);
        sigh.connect(bp);
        bp.connect(sg);
        sg.connect(this.sfxGain);
        sigh.start(now, 0.2);
        sigh.stop(now + 0.34);
      }
      return;
    }

    if (speaker === 'yann') {
      const baseFreq = mood === 'ominous' ? 110.0 : mood === 'intense' ? 130.81 : 123.47;
      const horn = ctx.createOscillator();
      horn.type = 'sawtooth';
      horn.frequency.setValueAtTime(baseFreq * 1.05, now);
      horn.frequency.exponentialRampToValueAtTime(baseFreq * 0.88, now + 0.26);
      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.setValueAtTime(mood === 'ominous' ? 420 : 580, now);
      lp.Q.value = 2.2;
      const hg = ctx.createGain();
      hg.gain.setValueAtTime(0.0005, now);
      hg.gain.linearRampToValueAtTime(0.14, now + 0.032);
      hg.gain.exponentialRampToValueAtTime(0.0005, now + 0.34);
      horn.connect(lp);
      lp.connect(hg);
      hg.connect(this.sfxGain);
      if (this.sfxReverbSend) hg.connect(this.sfxReverbSend);
      horn.start(now);
      horn.stop(now + 0.38);

      if (this.pinkNoiseBuffer) {
        const breath = ctx.createBufferSource();
        breath.buffer = this.pinkNoiseBuffer;
        const bp = ctx.createBiquadFilter();
        bp.type = 'bandpass';
        bp.frequency.setValueAtTime(360, now);
        bp.frequency.exponentialRampToValueAtTime(220, now + 0.22);
        bp.Q.value = 3.1;
        const bg = ctx.createGain();
        bg.gain.setValueAtTime(0.0005, now);
        bg.gain.linearRampToValueAtTime(0.09, now + 0.025);
        bg.gain.exponentialRampToValueAtTime(0.0005, now + 0.26);
        breath.connect(bp);
        bp.connect(bg);
        bg.connect(this.sfxGain);
        breath.start(now, 0.7);
        breath.stop(now + 0.28);
      }
      return;
    }

    if (speaker === 'ronan') {
      const freqs = mood === 'intense' ? [440.0, 659.25] : [392.0, 587.33];
      freqs.forEach((freq, idx) => {
        const t = now + idx * 0.09;
        const o = ctx.createOscillator();
        o.type = 'sine';
        o.frequency.setValueAtTime(freq, t);
        const g = ctx.createGain();
        g.gain.setValueAtTime(0.0005, t);
        g.gain.linearRampToValueAtTime(0.11, t + 0.02);
        g.gain.exponentialRampToValueAtTime(0.0005, t + 1.05);
        o.connect(g);
        g.connect(this.sfxGain!);
        if (this.sfxReverbSend) g.connect(this.sfxReverbSend);
        o.start(t);
        o.stop(t + 1.1);
      });
      return;
    }

    // `sonneur`: hollow resonant bronze-bell vocal swell
    const bellRoot = mood === 'intense' ? 146.83 : 130.81;
    [0.5, 1.0, 1.183, 1.506].forEach((ratio, idx) => {
      const o = ctx.createOscillator();
      o.type = idx === 0 ? 'triangle' : 'sine';
      o.frequency.setValueAtTime(bellRoot * ratio, now);
      o.frequency.exponentialRampToValueAtTime(bellRoot * ratio * 0.96, now + 0.95);
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0005, now);
      g.gain.linearRampToValueAtTime(idx === 0 ? 0.16 : 0.09, now + 0.09);
      g.gain.exponentialRampToValueAtTime(0.0005, now + 1.15);
      o.connect(g);
      g.connect(this.sfxGain!);
      if (this.sfxReverbSend) g.connect(this.sfxReverbSend);
      o.start(now);
      o.stop(now + 1.2);
    });
  }

  /**
   * Crisp high-resonance metallic steel ring layered over perfect parries for V14 punch.
   */
  public playParryFlashAccent(): void {
    const ctx = this.ensureReady();
    if (!ctx || !this.sfxGain) return;
    const now = ctx.currentTime;

    [1174.66, 1760.0, 2637.02].forEach((freq, idx) => {
      const o = ctx.createOscillator();
      o.type = idx === 0 ? 'triangle' : 'sine';
      o.frequency.setValueAtTime(freq, now);
      o.frequency.exponentialRampToValueAtTime(freq * 1.04, now + 0.14);
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0005, now);
      g.gain.linearRampToValueAtTime(idx === 0 ? 0.19 : 0.11, now + 0.004);
      g.gain.exponentialRampToValueAtTime(0.0005, now + 0.36);
      o.connect(g);
      g.connect(this.sfxGain!);
      if (this.sfxReverbSend) g.connect(this.sfxReverbSend);
      o.start(now);
      o.stop(now + 0.39);
    });
  }

  /**
   * Tight low-end sub punch fired on hit-stop impact frames for weighty combat feedback.
   */
  public playHitStopPunch(heavy = false): void {
    const ctx = this.ensureReady();
    if (!ctx || !this.sfxGain) return;
    const now = ctx.currentTime;

    const sub = ctx.createOscillator();
    sub.type = 'sine';
    sub.frequency.setValueAtTime(heavy ? 115 : 138, now);
    sub.frequency.exponentialRampToValueAtTime(heavy ? 36 : 48, now + (heavy ? 0.18 : 0.12));

    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0005, now);
    g.gain.linearRampToValueAtTime(heavy ? 0.34 : 0.24, now + 0.006);
    g.gain.exponentialRampToValueAtTime(0.0005, now + (heavy ? 0.22 : 0.15));

    sub.connect(g);
    g.connect(this.sfxGain);
    sub.start(now);
    sub.stop(now + 0.24);
  }

  /**
   * BD Roast Duel ink-stamp impact:
   * - 'touche': sharp wooden mug slam + brass ring
   * - 'parade': crisp dry woodblock tap + harmonic ping
   * - 'bide': dull comical low trombone-like drop
   */
  public playRoastImpact(kind: 'touche' | 'parade' | 'bide'): void {
    const ctx = this.ensureReady();
    if (!ctx || !this.sfxGain) return;
    const now = ctx.currentTime;

    if (kind === 'touche') {
      const slam = ctx.createOscillator();
      slam.type = 'triangle';
      slam.frequency.setValueAtTime(190, now);
      slam.frequency.exponentialRampToValueAtTime(58, now + 0.14);
      const sg = ctx.createGain();
      sg.gain.setValueAtTime(0.0005, now);
      sg.gain.linearRampToValueAtTime(0.32, now + 0.006);
      sg.gain.exponentialRampToValueAtTime(0.0005, now + 0.18);
      slam.connect(sg);
      sg.connect(this.sfxGain);
      slam.start(now);
      slam.stop(now + 0.2);

      [587.33, 880.0].forEach((freq, i) => {
        const o = ctx.createOscillator();
        o.type = i === 0 ? 'triangle' : 'sine';
        o.frequency.setValueAtTime(freq, now + 0.02);
        const g = ctx.createGain();
        g.gain.setValueAtTime(0.0005, now + 0.02);
        g.gain.linearRampToValueAtTime(i === 0 ? 0.15 : 0.09, now + 0.03);
        g.gain.exponentialRampToValueAtTime(0.0005, now + 0.34);
        o.connect(g);
        g.connect(this.sfxGain!);
        if (this.sfxReverbSend) g.connect(this.sfxReverbSend);
        o.start(now + 0.02);
        o.stop(now + 0.36);
      });
      return;
    }

    if (kind === 'parade') {
      const o = ctx.createOscillator();
      o.type = 'triangle';
      o.frequency.setValueAtTime(440, now);
      o.frequency.exponentialRampToValueAtTime(523.25, now + 0.08);
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0005, now);
      g.gain.linearRampToValueAtTime(0.18, now + 0.008);
      g.gain.exponentialRampToValueAtTime(0.0005, now + 0.18);
      o.connect(g);
      g.connect(this.sfxGain);
      o.start(now);
      o.stop(now + 0.2);
      return;
    }

    const flop = ctx.createOscillator();
    flop.type = 'sawtooth';
    flop.frequency.setValueAtTime(165, now);
    flop.frequency.exponentialRampToValueAtTime(78, now + 0.28);
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 420;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0005, now);
    g.gain.linearRampToValueAtTime(0.16, now + 0.015);
    g.gain.exponentialRampToValueAtTime(0.0005, now + 0.32);
    flop.connect(lp);
    lp.connect(g);
    g.connect(this.sfxGain);
    flop.start(now);
    flop.stop(now + 0.35);
  }

  /**
   * Stylized tavern crowd burst (cheer vs groan) synthesized from filtered pink noise.
   */
  public playCrowdReaction(kind: 'cheer' | 'groan'): void {
    const ctx = this.ensureReady();
    if (!ctx || !this.sfxGain || !this.pinkNoiseBuffer) return;
    const now = ctx.currentTime;

    const src = ctx.createBufferSource();
    src.buffer = this.pinkNoiseBuffer;
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.Q.value = kind === 'cheer' ? 1.8 : 2.6;
    bp.frequency.setValueAtTime(kind === 'cheer' ? 540 : 380, now);
    bp.frequency.exponentialRampToValueAtTime(kind === 'cheer' ? 980 : 190, now + 0.42);

    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0005, now);
    g.gain.linearRampToValueAtTime(kind === 'cheer' ? 0.22 : 0.16, now + 0.08);
    g.gain.exponentialRampToValueAtTime(0.0005, now + 0.56);

    src.connect(bp);
    bp.connect(g);
    g.connect(this.sfxGain);
    if (this.sfxReverbSend) g.connect(this.sfxReverbSend);
    src.start(now, Math.random() * 1.5);
    src.stop(now + 0.6);
  }

  /**
   * Warm golden chime played when banking an expedition haul safely at Havre de Ker-Ys.
   */
  public playExtractionChime(): void {
    const ctx = this.ensureReady();
    if (!ctx || !this.sfxGain) return;
    const now = ctx.currentTime;
    [392.0, 493.88, 587.33, 783.99].forEach((freq, idx) => {
      const t = now + idx * 0.085;
      const o = ctx.createOscillator();
      o.type = idx % 2 === 0 ? 'triangle' : 'sine';
      o.frequency.setValueAtTime(freq, t);
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0005, t);
      g.gain.linearRampToValueAtTime(0.14, t + 0.015);
      g.gain.exponentialRampToValueAtTime(0.0005, t + 0.85);
      o.connect(g);
      g.connect(this.sfxGain!);
      if (this.sfxReverbSend) g.connect(this.sfxReverbSend);
      o.start(t);
      o.stop(t + 0.9);
    });
  }

  /**
   * Crisp parchment rustle when opening Portolan map, logbook, or entering a 2.5D scene plate.
   */
  public playPageTurn(): void {
    const ctx = this.ensureReady();
    if (!ctx || !this.sfxGain || !this.noiseBuffer) return;
    const now = ctx.currentTime;
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.Q.value = 1.4;
    bp.frequency.setValueAtTime(1600, now);
    bp.frequency.exponentialRampToValueAtTime(3400, now + 0.09);
    bp.frequency.exponentialRampToValueAtTime(1200, now + 0.16);

    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0005, now);
    g.gain.linearRampToValueAtTime(0.11, now + 0.025);
    g.gain.exponentialRampToValueAtTime(0.0005, now + 0.17);

    src.connect(bp);
    bp.connect(g);
    g.connect(this.sfxGain);
    src.start(now, Math.random());
    src.stop(now + 0.19);
  }

  /**
   * Timber crunch & low water-slap when boat hull strikes a reef or suffers shipwreck.
   */
  public playHullCrack(): void {
    const ctx = this.ensureReady();
    if (!ctx || !this.sfxGain || !this.noiseBuffer) return;
    const now = ctx.currentTime;

    const thud = ctx.createOscillator();
    thud.type = 'triangle';
    thud.frequency.setValueAtTime(128, now);
    thud.frequency.exponentialRampToValueAtTime(38, now + 0.22);
    const tg = ctx.createGain();
    tg.gain.setValueAtTime(0.0005, now);
    tg.gain.linearRampToValueAtTime(0.32, now + 0.008);
    tg.gain.exponentialRampToValueAtTime(0.0005, now + 0.28);
    thud.connect(tg);
    tg.connect(this.sfxGain);
    thud.start(now);
    thud.stop(now + 0.3);

    const crack = ctx.createBufferSource();
    crack.buffer = this.noiseBuffer;
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(920, now);
    bp.frequency.exponentialRampToValueAtTime(280, now + 0.18);
    bp.Q.value = 1.6;
    const cg = ctx.createGain();
    cg.gain.setValueAtTime(0.0005, now);
    cg.gain.linearRampToValueAtTime(0.24, now + 0.005);
    cg.gain.exponentialRampToValueAtTime(0.0005, now + 0.22);
    crack.connect(bp);
    bp.connect(cg);
    cg.connect(this.sfxGain);
    crack.start(now, 0.2);
    crack.stop(now + 0.24);
  }

  /**
   * Dramatic crisp ink-frame snap + sub punch for 2.5D BD battle impact frames.
   */
  public playImpactFrame(): void {
    const ctx = this.ensureReady();
    if (!ctx || !this.sfxGain || !this.noiseBuffer) return;
    const now = ctx.currentTime;

    const sub = ctx.createOscillator();
    sub.type = 'sine';
    sub.frequency.setValueAtTime(155, now);
    sub.frequency.exponentialRampToValueAtTime(34, now + 0.14);
    const sg = ctx.createGain();
    sg.gain.setValueAtTime(0.0005, now);
    sg.gain.linearRampToValueAtTime(0.36, now + 0.004);
    sg.gain.exponentialRampToValueAtTime(0.0005, now + 0.18);
    sub.connect(sg);
    sg.connect(this.sfxGain);
    sub.start(now);
    sub.stop(now + 0.2);

    const snap = ctx.createBufferSource();
    snap.buffer = this.noiseBuffer;
    const hp = ctx.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.value = 1800;
    const ng = ctx.createGain();
    ng.gain.setValueAtTime(0.0005, now);
    ng.gain.linearRampToValueAtTime(0.18, now + 0.003);
    ng.gain.exponentialRampToValueAtTime(0.0005, now + 0.075);
    snap.connect(hp);
    hp.connect(ng);
    ng.connect(this.sfxGain);
    snap.start(now, 0.1);
    snap.stop(now + 0.09);
  }
}

export type CharacterSpeakerId = 'katell' | 'yann' | 'ronan' | 'sonneur';
export type CharacterMotifMood = 'calm' | 'intense' | 'ominous';

export const soundEngine = new SoundEngine();
