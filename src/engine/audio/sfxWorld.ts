// ============================================================================
// PENN-AR-BED — WORLD, SAILING & SACRED RITUAL PROCEDURAL SFX SYNTHESIZERS
// All exploration, maritime, footstep, discovery, and sanctuary bell SFX
// routed through the `sfx` bus (+ cliffside reverb).
// ============================================================================

import {
  type AudioContextBus,
  BRONZE_BELL_PARTIALS,
  PENTATONIC_FREQS,
} from './audioContextBus';

export function synthRuneChime(
  bus: AudioContextBus,
  stepIndex: number,
  perfect: boolean
): void {
  const ctx = bus.ensureReady();
  const sfxGain = bus.getBusGain('sfx');
  const sfxReverbSend = bus.getSfxReverbSend();
  if (!ctx || !sfxGain) return;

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
  gain.connect(sfxGain);
  if (sfxReverbSend) gain.connect(sfxReverbSend);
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
    sGain.connect(sfxGain);
    if (sfxReverbSend) sGain.connect(sfxReverbSend);
    shimmer.start(now + 0.04);
    shimmer.stop(now + 0.94);
  }
}

/**
 * Earth-shaking granite tremor + haunting bronze abbey bell + spectral gothic choir chord!
 */
export function synthMenhirAwaken(bus: AudioContextBus): void {
  const ctx = bus.ensureReady();
  const sfxGain = bus.getBusGain('sfx');
  const sfxReverbSend = bus.getSfxReverbSend();
  const pinkNoiseBuffer = bus.getPinkNoiseBuffer();
  if (!ctx || !sfxGain || !pinkNoiseBuffer) return;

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
  subGain.connect(sfxGain);
  if (sfxReverbSend) subGain.connect(sfxReverbSend);
  sub.start(now);
  sub.stop(now + 2.7);

  const stoneGrind = ctx.createBufferSource();
  stoneGrind.buffer = pinkNoiseBuffer;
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
  stoneGain.connect(sfxGain);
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
    g.connect(sfxGain);
    if (sfxReverbSend) g.connect(sfxReverbSend);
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
  choirBus.connect(sfxGain);
  if (sfxReverbSend) choirBus.connect(sfxReverbSend);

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

export function synthOarSplash(
  bus: AudioContextBus,
  quality: 'perfect' | 'good' | 'miss'
): void {
  const ctx = bus.ensureReady();
  const sfxGain = bus.getBusGain('sfx');
  const noiseBuffer = bus.getWhiteNoiseBuffer();
  if (!ctx || !sfxGain || !noiseBuffer) return;

  const now = ctx.currentTime;
  const src = ctx.createBufferSource();
  src.buffer = noiseBuffer;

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
    kGain.connect(sfxGain);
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
      aGain.connect(sfxGain);
      accent.start(now + 0.02);
      accent.stop(now + 0.35);
    }
  }

  src.connect(filter);
  filter.connect(gain);
  gain.connect(sfxGain);
  src.start(now);
  src.stop(now + 0.42);
}

/**
 * Timber crunch & low water-slap when boat hull strikes a reef or suffers shipwreck.
 */
export function synthHullCrack(bus: AudioContextBus): void {
  const ctx = bus.ensureReady();
  const sfxGain = bus.getBusGain('sfx');
  const noiseBuffer = bus.getWhiteNoiseBuffer();
  if (!ctx || !sfxGain || !noiseBuffer) return;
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
  tg.connect(sfxGain);
  thud.start(now);
  thud.stop(now + 0.3);

  const crack = ctx.createBufferSource();
  crack.buffer = noiseBuffer;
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
  cg.connect(sfxGain);
  crack.start(now, 0.2);
  crack.stop(now + 0.24);
}

/**
 * Subtle, organic surface-aware footsteps with ±12% pitch & gentle velocity randomization.
 */
export function synthFootstep(
  bus: AudioContextBus,
  surface: 'mud' | 'stone' | 'wood',
  sprint: boolean
): void {
  const ctx = bus.ensureReady();
  const sfxGain = bus.getBusGain('sfx');
  const noiseBuffer = bus.getWhiteNoiseBuffer();
  const pinkNoiseBuffer = bus.getPinkNoiseBuffer();
  if (!ctx || !sfxGain || !pinkNoiseBuffer || !noiseBuffer) return;

  const now = ctx.currentTime;
  const pitchJitter = 0.88 + Math.random() * 0.24; // ±12%
  const velJitter = 0.86 + Math.random() * 0.28;
  const sprintBoost = sprint ? 1.32 : 1.0;
  const level = sprintBoost * velJitter;

  if (surface === 'mud') {
    // Soft damp wet earth thud + delicate squelch
    const mudSrc = ctx.createBufferSource();
    mudSrc.buffer = pinkNoiseBuffer;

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
    mudGain.connect(sfxGain);
    mudSrc.start(now, Math.random() * 3.5);
    mudSrc.stop(now + 0.12);

    // Tiny wet squelch shimmer
    const wetSrc = ctx.createBufferSource();
    wetSrc.buffer = noiseBuffer;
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
    wetGain.connect(sfxGain);
    wetSrc.start(now + 0.015, Math.random() * 2.0);
    wetSrc.stop(now + 0.095);
  } else if (surface === 'stone') {
    // Crisp resonant wet flagstone heel tap
    const tapSrc = ctx.createBufferSource();
    tapSrc.buffer = noiseBuffer;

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
    tapGain.connect(sfxGain);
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
    bGain.connect(sfxGain);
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
    pGain.connect(sfxGain);
    plank.start(now);
    plank.stop(now + 0.11);

    // Crisp plank heel knock
    const knockSrc = ctx.createBufferSource();
    knockSrc.buffer = pinkNoiseBuffer;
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
    kGain.connect(sfxGain);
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
      cGain.connect(sfxGain);
      creak.start(now + 0.02);
      creak.stop(now + 0.16);
    }
  }
}

/**
 * Warm arcane discovery chime for Lore Steles (mysterious stone-harp) and Relics d'Ys (golden harmonic).
 */
export function synthArcaneDiscovery(bus: AudioContextBus, isRelic = false): void {
  const ctx = bus.ensureReady();
  const sfxGain = bus.getBusGain('sfx');
  const sfxReverbSend = bus.getSfxReverbSend();
  if (!ctx || !sfxGain) return;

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
    g.connect(sfxGain);
    if (sfxReverbSend) g.connect(sfxReverbSend);
    osc.start(t);
    osc.stop(t + decay + 0.05);
  });
}

/**
 * Subtle deep hollow atmospheric Dark Souls-style stone-whoosh chime on Region Discovery.
 */
export function synthRegionDiscovered(bus: AudioContextBus): void {
  const ctx = bus.ensureReady();
  const sfxGain = bus.getBusGain('sfx');
  const sfxReverbSend = bus.getSfxReverbSend();
  const pinkNoiseBuffer = bus.getPinkNoiseBuffer();
  if (!ctx || !sfxGain || !pinkNoiseBuffer) return;

  const now = ctx.currentTime;

  // 1. Hollow airy stone-cavern whoosh swell
  const whoosh = ctx.createBufferSource();
  whoosh.buffer = pinkNoiseBuffer;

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
  wGain.connect(sfxGain);
  if (sfxReverbSend) wGain.connect(sfxReverbSend);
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
  sGain.connect(sfxGain);
  if (sfxReverbSend) sGain.connect(sfxReverbSend);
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
    g.connect(sfxGain);
    if (sfxReverbSend) g.connect(sfxReverbSend);
    osc.start(t);
    osc.stop(t + 1.8);
  });
}

/**
 * Soothing warm Breton herbal harp chord when healed by Katell la Guérisseuse.
 */
export function synthKatellHeal(bus: AudioContextBus): void {
  const ctx = bus.ensureReady();
  const sfxGain = bus.getBusGain('sfx');
  const sfxReverbSend = bus.getSfxReverbSend();
  if (!ctx || !sfxGain) return;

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
    env.connect(sfxGain);
    if (sfxReverbSend) env.connect(sfxReverbSend);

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
export function synthBraspartsSanctuaryBell(bus: AudioContextBus): void {
  const ctx = bus.ensureReady();
  const sfxGain = bus.getBusGain('sfx');
  const sfxReverbSend = bus.getSfxReverbSend();
  if (!ctx || !sfxGain) return;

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
    subGain.connect(sfxGain);
    if (sfxReverbSend) subGain.connect(sfxReverbSend);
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
      g.connect(sfxGain);
      if (sfxReverbSend) g.connect(sfxReverbSend);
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
  choirGain.connect(sfxGain);
  if (sfxReverbSend) choirGain.connect(sfxReverbSend);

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
export function synthMutedBellCreak(bus: AudioContextBus): void {
  const ctx = bus.ensureReady();
  const sfxGain = bus.getBusGain('sfx');
  const sfxReverbSend = bus.getSfxReverbSend();
  const pinkNoiseBuffer = bus.getPinkNoiseBuffer();
  if (!ctx || !sfxGain || !pinkNoiseBuffer) return;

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
  creakGain.connect(sfxGain);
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
  thudGain.connect(sfxGain);
  if (sfxReverbSend) thudGain.connect(sfxReverbSend);
  thud.start(now + 0.14);
  thud.stop(now + 0.76);
}
