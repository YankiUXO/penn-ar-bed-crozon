// ============================================================================
// PENN-AR-BED — PROCEDURAL AMBIENT BED ENGINE
// Continuous spatial Breton soundscape routed through the `ambient` bus:
// - Finistère rain / crachin (body + mist, indoor shelter lowpass muffling)
// - Dual howling coastal wind gusts + crashing Atlantic surf swells
// - Crackling hamlet/tavern hearth fire + randomized ember pops
// - Babbling highland creek ("Ruisseau de Ker-Ys")
// - Yeun Elez peat-bog / Veil low drone & distant sigh
// - Scheduled distant Atlantic thunder & day/night Finistère wildlife calls
// ============================================================================

import type { AmbienceProfile } from '../../config/worldContract';
import { type AudioContextBus, clamp01 } from './audioContextBus';

export interface AtmosphereAudioParams {
  rainIntensity: number;
  windStrength: number;
  nightFactor: number;
  seagullActivity: number;
  insideShelter: boolean;
}

export class AmbientBedEngine {
  private readonly bus: AudioContextBus;

  private rainFilter: BiquadFilterNode | null = null;
  private rainBusGain: GainNode | null = null;
  private coastalGain: GainNode | null = null;
  private hearthGain: GainNode | null = null;
  private creekGain: GainNode | null = null;
  private bogGain: GainNode | null = null;

  private gale1GainNode: GainNode | null = null;
  private gale2GainNode: GainNode | null = null;
  private gale1AmpDepthNode: GainNode | null = null;
  private gale2AmpDepthNode: GainNode | null = null;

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
  private started = false;

  constructor(bus: AudioContextBus) {
    this.bus = bus;
    this.bus.onInitialized((ctx) => this.setupGraph(ctx));
  }

  private setupGraph(ctx: AudioContext): void {
    if (this.started) return;
    const ambientGain = this.bus.getBusGain('ambient');
    if (!ambientGain) return;

    // Dedicated rain bus (lowpass + gain) so Tavern interior muffles downpour smoothly
    this.rainFilter = ctx.createBiquadFilter();
    this.rainFilter.type = 'lowpass';
    this.rainFilter.frequency.value = 12000;
    this.rainFilter.Q.value = 0.7;

    this.rainBusGain = ctx.createGain();
    this.rainBusGain.gain.value = 1.0;

    this.rainFilter.connect(this.rainBusGain);
    this.rainBusGain.connect(ambientGain);

    // Spatial biome sub-buses driven by setAmbienceMix(profile)
    this.coastalGain = ctx.createGain();
    this.coastalGain.gain.value = 0.42;
    this.coastalGain.connect(ambientGain);

    this.hearthGain = ctx.createGain();
    this.hearthGain.gain.value = 0.58;
    this.hearthGain.connect(ambientGain);

    this.creekGain = ctx.createGain();
    this.creekGain.gain.value = 0.12;
    this.creekGain.connect(ambientGain);

    this.bogGain = ctx.createGain();
    this.bogGain.gain.value = 0.0;
    this.bogGain.connect(ambientGain);

    this.startAmbientLoops(ctx, ambientGain);
    this.started = true;

    this.setAmbienceMix(this.lastAmbience);
    this.scheduleDistantThunder();
    this.scheduleEmberCrackle();
    this.scheduleWildlifeCalls();
  }

  /**
   * Bleak North Atlantic & Breton Countryside Spatial Soundscape:
   * 1. Heavy pelting Finistère rain (warm downpour + crisp mist hiss)
   * 2. Two resonant howling coastal gale wind gusts (routed via coastalGain)
   * 3. Deep crashing Atlantic surf swells (routed via coastalGain)
   * 4. Crackling Hamlet Hearth Fire (routed via hearthGain)
   * 5. Babbling Highland Creek "Ruisseau de Ker-Ys" (routed via creekGain)
   * 6. Yeun Elez peat-bog low drone & distant sigh (routed via bogGain)
   */
  private startAmbientLoops(ctx: AudioContext, ambientGain: GainNode): void {
    const pinkNoiseBuffer = this.bus.getPinkNoiseBuffer();
    const noiseBuffer = this.bus.getWhiteNoiseBuffer();
    if (
      !this.coastalGain ||
      !this.hearthGain ||
      !this.creekGain ||
      !pinkNoiseBuffer ||
      !noiseBuffer
    ) {
      return;
    }

    // 1A. Heavy pelting rain body (warm storm downpour)
    const rainBodySrc = ctx.createBufferSource();
    rainBodySrc.buffer = pinkNoiseBuffer;
    rainBodySrc.loop = true;

    const rainBodyFilter = ctx.createBiquadFilter();
    rainBodyFilter.type = 'bandpass';
    rainBodyFilter.frequency.value = 1750;
    rainBodyFilter.Q.value = 0.58;

    const rainBodyGain = ctx.createGain();
    rainBodyGain.gain.value = 0.068;

    rainBodySrc.connect(rainBodyFilter);
    rainBodyFilter.connect(rainBodyGain);
    rainBodyGain.connect(this.rainFilter ?? ambientGain);
    rainBodySrc.start();

    // 1B. Fine pelting raindrop hiss (high-frequency mist spray)
    const rainMistSrc = ctx.createBufferSource();
    rainMistSrc.buffer = pinkNoiseBuffer;
    rainMistSrc.loop = true;

    const rainMistFilter = ctx.createBiquadFilter();
    rainMistFilter.type = 'bandpass';
    rainMistFilter.frequency.value = 3900;
    rainMistFilter.Q.value = 0.9;

    const rainMistGain = ctx.createGain();
    rainMistGain.gain.value = 0.022;

    rainMistSrc.connect(rainMistFilter);
    rainMistFilter.connect(rainMistGain);
    rainMistGain.connect(this.rainFilter ?? ambientGain);
    rainMistSrc.start(0, 1.3);

    // 2A. Resonant Howling Coastal Gale #1 (low granite-cliff moan, 220-560 Hz -> coastalGain)
    const gale1Src = ctx.createBufferSource();
    gale1Src.buffer = pinkNoiseBuffer;
    gale1Src.loop = true;

    const gale1Filter = ctx.createBiquadFilter();
    gale1Filter.type = 'bandpass';
    gale1Filter.frequency.value = 360;
    gale1Filter.Q.value = 3.8;

    const gale1Gain = ctx.createGain();
    gale1Gain.gain.value = 0.048;
    this.gale1GainNode = gale1Gain;

    const gale1FreqLfo = ctx.createOscillator();
    gale1FreqLfo.type = 'sine';
    gale1FreqLfo.frequency.value = 0.085;
    const gale1FreqDepth = ctx.createGain();
    gale1FreqDepth.gain.value = 155;
    gale1FreqLfo.connect(gale1FreqDepth);
    gale1FreqDepth.connect(gale1Filter.frequency);

    const gale1AmpLfo = ctx.createOscillator();
    gale1AmpLfo.type = 'sine';
    gale1AmpLfo.frequency.value = 0.062;
    const gale1AmpDepth = ctx.createGain();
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
    const gale2Src = ctx.createBufferSource();
    gale2Src.buffer = pinkNoiseBuffer;
    gale2Src.loop = true;

    const gale2Filter = ctx.createBiquadFilter();
    gale2Filter.type = 'bandpass';
    gale2Filter.frequency.value = 780;
    gale2Filter.Q.value = 4.6;

    const gale2Gain = ctx.createGain();
    gale2Gain.gain.value = 0.022;
    this.gale2GainNode = gale2Gain;

    const gale2FreqLfo = ctx.createOscillator();
    gale2FreqLfo.type = 'sine';
    gale2FreqLfo.frequency.value = 0.125;
    const gale2FreqDepth = ctx.createGain();
    gale2FreqDepth.gain.value = 260;
    gale2FreqLfo.connect(gale2FreqDepth);
    gale2FreqDepth.connect(gale2Filter.frequency);

    const gale2AmpLfo = ctx.createOscillator();
    gale2AmpLfo.type = 'sine';
    gale2AmpLfo.frequency.value = 0.095;
    const gale2AmpDepth = ctx.createGain();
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
    const surfSubSrc = ctx.createBufferSource();
    surfSubSrc.buffer = pinkNoiseBuffer;
    surfSubSrc.loop = true;

    const surfSubFilter = ctx.createBiquadFilter();
    surfSubFilter.type = 'lowpass';
    surfSubFilter.frequency.value = 155;
    surfSubFilter.Q.value = 1.1;

    const surfSubGain = ctx.createGain();
    surfSubGain.gain.value = 0.145;

    const surfLfo = ctx.createOscillator();
    surfLfo.type = 'sine';
    surfLfo.frequency.value = 0.11;

    const surfSubFreqDepth = ctx.createGain();
    surfSubFreqDepth.gain.value = 95;
    const surfSubGainDepth = ctx.createGain();
    surfSubGainDepth.gain.value = 0.07;

    surfLfo.connect(surfSubFreqDepth);
    surfSubFreqDepth.connect(surfSubFilter.frequency);
    surfLfo.connect(surfSubGainDepth);
    surfSubGainDepth.connect(surfSubGain.gain);

    surfSubSrc.connect(surfSubFilter);
    surfSubFilter.connect(surfSubGain);
    surfSubGain.connect(this.coastalGain);

    // 3B. Frothy Atlantic Wave-Break Wash (mid-band surf foam crest -> coastalGain)
    const surfWashSrc = ctx.createBufferSource();
    surfWashSrc.buffer = pinkNoiseBuffer;
    surfWashSrc.loop = true;

    const surfWashFilter = ctx.createBiquadFilter();
    surfWashFilter.type = 'bandpass';
    surfWashFilter.frequency.value = 470;
    surfWashFilter.Q.value = 0.85;

    const surfWashGain = ctx.createGain();
    surfWashGain.gain.value = 0.052;

    const surfWashDepth = ctx.createGain();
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
    const hearthLowSrc = ctx.createBufferSource();
    hearthLowSrc.buffer = pinkNoiseBuffer;
    hearthLowSrc.loop = true;

    const hearthLowFilter = ctx.createBiquadFilter();
    hearthLowFilter.type = 'lowpass';
    hearthLowFilter.frequency.value = 235;
    hearthLowFilter.Q.value = 0.9;

    const hearthLowGain = ctx.createGain();
    hearthLowGain.gain.value = 0.24;

    const fireLfoA = ctx.createOscillator();
    fireLfoA.type = 'sine';
    fireLfoA.frequency.value = 0.43;
    const fireLfoADepth = ctx.createGain();
    fireLfoADepth.gain.value = 0.065;
    fireLfoA.connect(fireLfoADepth);
    fireLfoADepth.connect(hearthLowGain.gain);

    const fireFreqLfo = ctx.createOscillator();
    fireFreqLfo.type = 'sine';
    fireFreqLfo.frequency.value = 0.77;
    const fireFreqDepth = ctx.createGain();
    fireFreqDepth.gain.value = 55;
    fireFreqLfo.connect(fireFreqDepth);
    fireFreqDepth.connect(hearthLowFilter.frequency);

    hearthLowSrc.connect(hearthLowFilter);
    hearthLowFilter.connect(hearthLowGain);
    hearthLowGain.connect(this.hearthGain);

    // Subtle mid-warmth flame lap
    const hearthMidSrc = ctx.createBufferSource();
    hearthMidSrc.buffer = pinkNoiseBuffer;
    hearthMidSrc.loop = true;

    const hearthMidBp = ctx.createBiquadFilter();
    hearthMidBp.type = 'bandpass';
    hearthMidBp.frequency.value = 560;
    hearthMidBp.Q.value = 1.5;

    const hearthMidGain = ctx.createGain();
    hearthMidGain.gain.value = 0.044;
    const fireMidDepth = ctx.createGain();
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
    const creekLowSrc = ctx.createBufferSource();
    creekLowSrc.buffer = pinkNoiseBuffer;
    creekLowSrc.loop = true;

    const creekLowBp = ctx.createBiquadFilter();
    creekLowBp.type = 'bandpass';
    creekLowBp.frequency.value = 650;
    creekLowBp.Q.value = 1.6;

    const creekLowGain = ctx.createGain();
    creekLowGain.gain.value = 0.145;

    const brookLfoA = ctx.createOscillator();
    brookLfoA.type = 'sine';
    brookLfoA.frequency.value = 0.38;
    const brookFreqA = ctx.createGain();
    brookFreqA.gain.value = 160;
    brookLfoA.connect(brookFreqA);
    brookFreqA.connect(creekLowBp.frequency);

    const brookAmpA = ctx.createGain();
    brookAmpA.gain.value = 0.036;
    brookLfoA.connect(brookAmpA);
    brookAmpA.connect(creekLowGain.gain);

    creekLowSrc.connect(creekLowBp);
    creekLowBp.connect(creekLowGain);
    creekLowGain.connect(this.creekGain);

    // Bright sparkling brook babble (1450 Hz)
    const creekHighSrc = ctx.createBufferSource();
    creekHighSrc.buffer = noiseBuffer;
    creekHighSrc.loop = true;

    const creekHighBp = ctx.createBiquadFilter();
    creekHighBp.type = 'bandpass';
    creekHighBp.frequency.value = 1450;
    creekHighBp.Q.value = 2.4;

    const creekHighGain = ctx.createGain();
    creekHighGain.gain.value = 0.056;

    const brookLfoB = ctx.createOscillator();
    brookLfoB.type = 'sine';
    brookLfoB.frequency.value = 0.67;
    const brookFreqB = ctx.createGain();
    brookFreqB.gain.value = 360;
    brookLfoB.connect(brookFreqB);
    brookFreqB.connect(creekHighBp.frequency);

    const brookLfoC = ctx.createOscillator();
    brookLfoC.type = 'sine';
    brookLfoC.frequency.value = 0.94;
    const brookAmpB = ctx.createGain();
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

    // 6. Eerie hushed Yeun Elez peat-bog / Veil low drone & distant sigh (routed via bogGain)
    if (this.bogGain) {
      const bogSubSrc = ctx.createBufferSource();
      bogSubSrc.buffer = pinkNoiseBuffer;
      bogSubSrc.loop = true;

      const bogSubLp = ctx.createBiquadFilter();
      bogSubLp.type = 'lowpass';
      bogSubLp.frequency.value = 115;
      bogSubLp.Q.value = 1.4;

      const bogSubGain = ctx.createGain();
      bogSubGain.gain.value = 0.22;

      const bogLfo = ctx.createOscillator();
      bogLfo.type = 'sine';
      bogLfo.frequency.value = 0.055;
      const bogFreqDepth = ctx.createGain();
      bogFreqDepth.gain.value = 38;
      bogLfo.connect(bogFreqDepth);
      bogFreqDepth.connect(bogSubLp.frequency);

      bogSubSrc.connect(bogSubLp);
      bogSubLp.connect(bogSubGain);
      bogSubGain.connect(this.bogGain);

      const bogSighSrc = ctx.createBufferSource();
      bogSighSrc.buffer = pinkNoiseBuffer;
      bogSighSrc.loop = true;

      const bogSighBp = ctx.createBiquadFilter();
      bogSighBp.type = 'bandpass';
      bogSighBp.frequency.value = 310;
      bogSighBp.Q.value = 3.2;

      const bogSighGain = ctx.createGain();
      bogSighGain.gain.value = 0.026;

      const bogSighAmpDepth = ctx.createGain();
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
    const targetCoast = insideShelter
      ? clamp01(profile.coast) * 0.35
      : Math.max(0, Math.min(1.4, profile.coast));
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

    const ctx = this.bus.getContext();
    if (!ctx || !this.hearthGain || !this.creekGain || !this.coastalGain) return;
    const now = ctx.currentTime;

    this.hearthGain.gain.setTargetAtTime(targetHearth, now, 0.32);
    this.creekGain.gain.setTargetAtTime(targetCreek, now, 0.35);
    if (this.bogGain) {
      this.bogGain.gain.setTargetAtTime(targetBog, now, 0.45);
    }
    this.applyRainAndWindLevels(insideShelter);
  }

  /**
   * Modulates live rain intensity, coastal wind howl, indoor muffling,
   * and day/night seagull activity from evaluateAtmosphere().
   */
  public setAtmosphereAudio(params: AtmosphereAudioParams): void {
    this.weatherRainIntensity = clamp01(params.rainIntensity);
    this.weatherWindStrength = clamp01(params.windStrength);
    this.nightFactor = clamp01(params.nightFactor);
    this.seagullActivity = clamp01(params.seagullActivity);
    this.insideShelter = Boolean(params.insideShelter);
    this.applyRainAndWindLevels(this.insideShelter);
  }

  private applyRainAndWindLevels(insideShelter: boolean): void {
    const ctx = this.bus.getContext();
    if (!ctx) return;
    const now = ctx.currentTime;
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
        (0.005 + windAmt * 0.04) * windShelterMult,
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
    const ctx = this.bus.getContext();
    const ambientGain = this.bus.getBusGain('ambient');
    const reverbSend = this.bus.getSfxReverbSend();
    const pinkNoiseBuffer = this.bus.getPinkNoiseBuffer();
    if (!ctx || !ambientGain || !pinkNoiseBuffer) return;
    if (
      ctx.state !== 'running' ||
      this.bus.isMuted() ||
      this.bus.isBusMuted('ambient') ||
      this.insideShelter ||
      this.bus.isInBattle()
    ) {
      return;
    }

    const coastProx = this.lastAmbience.coast;
    const now = ctx.currentTime;
    // Compensate for ambient bus nominal gain (0.48) vs sfx bus (0.96) so loudness stays identical
    const busComp = 2.0;

    if (coastProx < 0.5) {
      if (this.nightFactor > 0.78 && Math.random() < 0.78) return;
      // Distant misty 2-pulse Breton crow caw (780 -> 540 Hz raspy bandpass sweep)
      const pulses = Math.random() < 0.25 ? 1 : 2;
      for (let i = 0; i < pulses; i++) {
        const t = now + i * (0.29 + Math.random() * 0.07);
        const dur = 0.21 + Math.random() * 0.06;

        const src = ctx.createBufferSource();
        src.buffer = pinkNoiseBuffer;

        const osc = ctx.createOscillator();
        osc.type = 'sawtooth';
        osc.frequency.setValueAtTime(760 + Math.random() * 55, t);
        osc.frequency.exponentialRampToValueAtTime(520 + Math.random() * 40, t + dur);

        const bp = ctx.createBiquadFilter();
        bp.type = 'bandpass';
        bp.Q.value = 4.2;
        bp.frequency.setValueAtTime(780, t);
        bp.frequency.exponentialRampToValueAtTime(540, t + dur);

        const noiseMix = ctx.createGain();
        noiseMix.gain.value = 0.72;
        const oscMix = ctx.createGain();
        oscMix.gain.value = 0.28;

        const env = ctx.createGain();
        env.gain.setValueAtTime(0.0004, t);
        env.gain.linearRampToValueAtTime(0.028 * busComp, t + 0.032);
        env.gain.exponentialRampToValueAtTime(0.016 * busComp, t + dur * 0.68);
        env.gain.exponentialRampToValueAtTime(0.0004, t + dur);

        src.connect(noiseMix);
        osc.connect(oscMix);
        noiseMix.connect(bp);
        oscMix.connect(bp);
        bp.connect(env);
        env.connect(ambientGain);
        if (reverbSend) {
          const revTap = ctx.createGain();
          revTap.gain.value = 0.5;
          env.connect(revTap);
          revTap.connect(reverbSend);
        }

        src.start(t, Math.random() * 2.5);
        osc.start(t);
        src.stop(t + dur + 0.04);
        osc.stop(t + dur + 0.04);
      }
    } else {
      // Quiet seagulls at night and during heavy squalls; active during bright days
      if (this.nightFactor > 0.72 || this.seagullActivity < 0.08) return;
      if (Math.random() > this.seagullActivity) return;
      const callGain = 0.026 * (0.52 + 0.48 * this.seagullActivity) * busComp;

      // Distant Atlantic seagull cry (1420 -> 1780 -> 1120 Hz)
      const dur = 0.56 + Math.random() * 0.16;
      const osc = ctx.createOscillator();
      osc.type = 'triangle';
      const jitter = 0.94 + Math.random() * 0.12;
      osc.frequency.setValueAtTime(1420 * jitter, now);
      osc.frequency.exponentialRampToValueAtTime(1780 * jitter, now + dur * 0.28);
      osc.frequency.exponentialRampToValueAtTime(1120 * jitter, now + dur);

      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.Q.value = 3.6;
      bp.frequency.setValueAtTime(1500 * jitter, now);
      bp.frequency.exponentialRampToValueAtTime(1180 * jitter, now + dur);

      const breath = ctx.createBufferSource();
      breath.buffer = pinkNoiseBuffer;
      const bGain = ctx.createGain();
      bGain.gain.value = 0.18;

      const env = ctx.createGain();
      env.gain.setValueAtTime(0.0004, now);
      env.gain.linearRampToValueAtTime(callGain, now + 0.065);
      env.gain.exponentialRampToValueAtTime(callGain * 0.58, now + dur * 0.55);
      env.gain.exponentialRampToValueAtTime(0.0004, now + dur);

      osc.connect(bp);
      breath.connect(bGain);
      bGain.connect(bp);
      bp.connect(env);
      env.connect(ambientGain);
      if (reverbSend) {
        const revTap = ctx.createGain();
        revTap.gain.value = 0.5;
        env.connect(revTap);
        revTap.connect(reverbSend);
      }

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
    const ctx = this.bus.getContext();
    const noiseBuffer = this.bus.getWhiteNoiseBuffer();
    if (!ctx || !this.hearthGain || !noiseBuffer) return;
    if (
      ctx.state !== 'running' ||
      this.bus.isMuted() ||
      this.bus.isBusMuted('ambient') ||
      this.hearthLevel < 0.04
    ) {
      return;
    }

    const now = ctx.currentTime;
    const count = Math.random() < 0.32 ? 2 : 1;

    for (let i = 0; i < count; i++) {
      const t = now + i * (0.025 + Math.random() * 0.045);
      const dur = 0.006 + Math.random() * 0.011;

      const src = ctx.createBufferSource();
      src.buffer = noiseBuffer;

      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.value = 2400 + Math.random() * 3200;
      bp.Q.value = 3.2;

      const g = ctx.createGain();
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
    const ctx = this.bus.getContext();
    const ambientGain = this.bus.getBusGain('ambient');
    const pinkNoiseBuffer = this.bus.getPinkNoiseBuffer();
    const noiseBuffer = this.bus.getWhiteNoiseBuffer();
    if (!this.bus.isInitialized() || !ctx || !ambientGain || !pinkNoiseBuffer) return;
    if (
      ctx.state !== 'running' ||
      this.bus.isMuted() ||
      this.bus.isBusMuted('ambient') ||
      this.bus.getMasterVolume() <= 0.001
    ) {
      return;
    }

    const now = ctx.currentTime;
    const totalDur = 4.8 + Math.random() * 2.0;
    const shelterMult = this.insideShelter ? 0.48 : 1.0;

    // Subtle crisp distant lightning crack when outdoors
    if (!this.insideShelter && noiseBuffer) {
      const crackDur = 0.24;
      const crackSrc = ctx.createBufferSource();
      crackSrc.buffer = noiseBuffer;

      const crackBp = ctx.createBiquadFilter();
      crackBp.type = 'bandpass';
      crackBp.frequency.setValueAtTime(1650, now);
      crackBp.frequency.exponentialRampToValueAtTime(340, now + crackDur);
      crackBp.Q.value = 1.2;

      const crackGain = ctx.createGain();
      crackGain.gain.setValueAtTime(0.0002, now);
      crackGain.gain.linearRampToValueAtTime(0.075, now + 0.015);
      crackGain.gain.exponentialRampToValueAtTime(0.0002, now + crackDur);

      crackSrc.connect(crackBp);
      crackBp.connect(crackGain);
      crackGain.connect(ambientGain);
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
      const src = ctx.createBufferSource();
      src.buffer = pinkNoiseBuffer;
      src.loop = true;

      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.setValueAtTime(cut * 1.45, t);
      lp.frequency.exponentialRampToValueAtTime(Math.max(42, cut * 0.48), t + dur);
      lp.Q.value = 1.2;

      const gain = ctx.createGain();
      gain.gain.setValueAtTime(0.0001, t);
      gain.gain.linearRampToValueAtTime(peak, t + 0.22);
      gain.gain.exponentialRampToValueAtTime(peak * 0.45, t + dur * 0.42);
      gain.gain.exponentialRampToValueAtTime(0.0001, t + dur);

      src.connect(lp);
      lp.connect(gain);
      gain.connect(ambientGain);
      src.start(t, Math.random() * 2.5);
      src.stop(t + dur + 0.05);
    });
  }

  /**
   * Clears scheduled ambient timers (useful for clean test teardown).
   */
  public dispose(): void {
    if (typeof window === 'undefined') return;
    if (this.thunderTimer !== null) {
      window.clearTimeout(this.thunderTimer);
      this.thunderTimer = null;
    }
    if (this.emberTimer !== null) {
      window.clearTimeout(this.emberTimer);
      this.emberTimer = null;
    }
    if (this.wildlifeTimer !== null) {
      window.clearTimeout(this.wildlifeTimer);
      this.wildlifeTimer = null;
    }
  }
}
