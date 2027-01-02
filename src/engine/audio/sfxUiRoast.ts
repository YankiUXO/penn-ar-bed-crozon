// ============================================================================
// PENN-AR-BED — CONSUMABLES, PROGRESSION, ROAST DUEL & UI SFX SYNTHESIZERS
// All consumable, progression fanfare, purification/extraction, roast duel,
// and UI interaction SFX routed through the `sfx` bus (+ cliffside reverb).
// ============================================================================

import type { AudioContextBus } from './audioContextBus';

/**
 * Distinct WebAudio SFX for Breton consumables (Cidre, Baume, Huile, Sel d'Iroise).
 */
export function synthConsumableUse(bus: AudioContextBus, id: string): void {
  const ctx = bus.ensureReady();
  const sfxGain = bus.getBusGain('sfx');
  const sfxReverbSend = bus.getSfxReverbSend();
  const pinkNoiseBuffer = bus.getPinkNoiseBuffer();
  const noiseBuffer = bus.getWhiteNoiseBuffer();
  if (!ctx || !sfxGain) return;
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
    pg.connect(sfxGain);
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
      og.connect(sfxGain);
      if (sfxReverbSend) og.connect(sfxReverbSend);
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
      og.connect(sfxGain);
      if (sfxReverbSend) og.connect(sfxReverbSend);
      o.start(t);
      o.stop(t + 0.7);
    });
  } else if (id === 'huile_lanterne') {
    // Bright wick flare + rising cyan harmonic
    if (pinkNoiseBuffer) {
      const flare = ctx.createBufferSource();
      flare.buffer = pinkNoiseBuffer;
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
      fg.connect(sfxGain);
      if (sfxReverbSend) fg.connect(sfxReverbSend);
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
    cg.connect(sfxGain);
    if (sfxReverbSend) cg.connect(sfxReverbSend);
    chime.start(now + 0.04);
    chime.stop(now + 0.58);
  } else {
    // `sel_iroise`: crisp crystalline salt crackle & bright shard ping
    if (noiseBuffer) {
      const crack = ctx.createBufferSource();
      crack.buffer = noiseBuffer;
      const hp = ctx.createBiquadFilter();
      hp.type = 'highpass';
      hp.frequency.value = 2600;
      const cg = ctx.createGain();
      cg.gain.setValueAtTime(0.0005, now);
      cg.gain.linearRampToValueAtTime(0.2, now + 0.008);
      cg.gain.exponentialRampToValueAtTime(0.0005, now + 0.22);
      crack.connect(hp);
      hp.connect(cg);
      cg.connect(sfxGain);
      if (sfxReverbSend) cg.connect(sfxReverbSend);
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
      og.connect(sfxGain);
      if (sfxReverbSend) og.connect(sfxReverbSend);
      o.start(t);
      o.stop(t + 0.38);
    });
  }
}

/**
 * Uplifting Breton open-fifth horn & Celtic bell triad fanfare on Rank-Up.
 */
export function synthRankUpFanfare(bus: AudioContextBus): void {
  const ctx = bus.ensureReady();
  const sfxGain = bus.getBusGain('sfx');
  const sfxReverbSend = bus.getSfxReverbSend();
  if (!ctx || !sfxGain) return;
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
    env.connect(sfxGain);
    if (sfxReverbSend) env.connect(sfxReverbSend);
    o1.start(t);
    o2.start(t);
    o1.stop(t + 1.85);
    o2.stop(t + 1.85);
  });
}

/**
 * Serene stone resonance + ascending chimes when a wayside cursed stone/dolmen is purified.
 */
export function synthWaysidePurified(bus: AudioContextBus): void {
  const ctx = bus.ensureReady();
  const sfxGain = bus.getBusGain('sfx');
  const sfxReverbSend = bus.getSfxReverbSend();
  if (!ctx || !sfxGain) return;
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
  sg.connect(sfxGain);
  if (sfxReverbSend) sg.connect(sfxReverbSend);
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
    g.connect(sfxGain);
    if (sfxReverbSend) g.connect(sfxReverbSend);
    o.start(t);
    o.stop(t + 1.0);
  });
}

/**
 * Warm golden chime played when banking an expedition haul safely at Havre de Ker-Ys.
 */
export function synthExtractionChime(bus: AudioContextBus): void {
  const ctx = bus.ensureReady();
  const sfxGain = bus.getBusGain('sfx');
  const sfxReverbSend = bus.getSfxReverbSend();
  if (!ctx || !sfxGain) return;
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
    g.connect(sfxGain);
    if (sfxReverbSend) g.connect(sfxReverbSend);
    o.start(t);
    o.stop(t + 0.9);
  });
}

export function synthUiClick(bus: AudioContextBus): void {
  const ctx = bus.ensureReady();
  const sfxGain = bus.getBusGain('sfx');
  if (!ctx || !sfxGain) return;

  const now = ctx.currentTime;
  const osc = ctx.createOscillator();
  osc.type = 'triangle';
  osc.frequency.setValueAtTime(540, now);
  osc.frequency.exponentialRampToValueAtTime(210, now + 0.045);

  const gain = ctx.createGain();
  gain.gain.setValueAtTime(0.11, now);
  gain.gain.exponentialRampToValueAtTime(0.001, now + 0.05);

  osc.connect(gain);
  gain.connect(sfxGain);
  osc.start(now);
  osc.stop(now + 0.06);
}

/**
 * Crisp parchment rustle when opening Portolan map, logbook, or entering a 2.5D scene plate.
 */
export function synthPageTurn(bus: AudioContextBus): void {
  const ctx = bus.ensureReady();
  const sfxGain = bus.getBusGain('sfx');
  const noiseBuffer = bus.getWhiteNoiseBuffer();
  if (!ctx || !sfxGain || !noiseBuffer) return;
  const now = ctx.currentTime;

  const src = ctx.createBufferSource();
  src.buffer = noiseBuffer;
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
  g.connect(sfxGain);
  src.start(now, Math.random());
  src.stop(now + 0.19);
}

/**
 * BD Roast Duel ink-stamp impact:
 * - 'touche': sharp wooden mug slam + brass ring
 * - 'parade': crisp dry woodblock tap + harmonic ping
 * - 'bide': dull comical low trombone-like drop
 */
export function synthRoastImpact(
  bus: AudioContextBus,
  kind: 'touche' | 'parade' | 'bide'
): void {
  const ctx = bus.ensureReady();
  const sfxGain = bus.getBusGain('sfx');
  const sfxReverbSend = bus.getSfxReverbSend();
  if (!ctx || !sfxGain) return;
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
    sg.connect(sfxGain);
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
      g.connect(sfxGain);
      if (sfxReverbSend) g.connect(sfxReverbSend);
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
    g.connect(sfxGain);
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
  g.connect(sfxGain);
  flop.start(now);
  flop.stop(now + 0.35);
}

/**
 * Stylized tavern crowd burst (cheer vs groan) synthesized from filtered pink noise.
 */
export function synthCrowdReaction(
  bus: AudioContextBus,
  kind: 'cheer' | 'groan'
): void {
  const ctx = bus.ensureReady();
  const sfxGain = bus.getBusGain('sfx');
  const sfxReverbSend = bus.getSfxReverbSend();
  const pinkNoiseBuffer = bus.getPinkNoiseBuffer();
  if (!ctx || !sfxGain || !pinkNoiseBuffer) return;
  const now = ctx.currentTime;

  const src = ctx.createBufferSource();
  src.buffer = pinkNoiseBuffer;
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
  g.connect(sfxGain);
  if (sfxReverbSend) g.connect(sfxReverbSend);
  src.start(now, Math.random() * 1.5);
  src.stop(now + 0.6);
}

// ============================================================================
// PHASE 2 — RPG PROGRESSION, ECONOMY, EQUIPMENT, COOKING & QUEST UI SFX
// ============================================================================

/**
 * Heroic Breton rising harp & open-fifth horn chord on Level-Up (Levels 1->30+).
 */
export function synthLevelUp(bus: AudioContextBus): void {
  const ctx = bus.ensureReady();
  const sfxGain = bus.getBusGain('sfx');
  const sfxReverbSend = bus.getSfxReverbSend();
  if (!ctx || !sfxGain) return;
  const now = ctx.currentTime;

  // Low Breton horn fifth foundation (D3 + A3)
  [146.83, 220.0].forEach((freq) => {
    const horn = ctx.createOscillator();
    horn.type = 'sawtooth';
    horn.frequency.setValueAtTime(freq, now);
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.setValueAtTime(520, now);
    lp.frequency.exponentialRampToValueAtTime(1150, now + 0.35);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0005, now);
    g.gain.linearRampToValueAtTime(0.075, now + 0.08);
    g.gain.exponentialRampToValueAtTime(0.0005, now + 1.45);
    horn.connect(lp);
    lp.connect(g);
    g.connect(sfxGain);
    if (sfxReverbSend) g.connect(sfxReverbSend);
    horn.start(now);
    horn.stop(now + 1.5);
  });

  // Crisp rising Celtic harp arpeggio (D4 -> F#4 -> A4 -> D5 -> F#5 -> A5 -> D6)
  const harpNotes = [293.66, 369.99, 440.0, 587.33, 739.99, 880.0, 1174.66];
  harpNotes.forEach((freq, idx) => {
    const t = now + idx * 0.055;
    const isApex = idx === harpNotes.length - 1;
    const osc = ctx.createOscillator();
    osc.type = isApex ? 'sine' : 'triangle';
    osc.frequency.setValueAtTime(freq, t);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0005, t);
    g.gain.linearRampToValueAtTime(isApex ? 0.17 : 0.12, t + 0.012);
    g.gain.exponentialRampToValueAtTime(0.0005, t + (isApex ? 1.65 : 0.85));
    osc.connect(g);
    g.connect(sfxGain);
    if (sfxReverbSend) g.connect(sfxReverbSend);
    osc.start(t);
    osc.stop(t + (isApex ? 1.7 : 0.9));
  });
}

/**
 * Crisp oghamic engraving snap + crystalline cyan triad chime when unlocking a talent node.
 */
export function synthTalentUnlock(bus: AudioContextBus): void {
  const ctx = bus.ensureReady();
  const sfxGain = bus.getBusGain('sfx');
  const sfxReverbSend = bus.getSfxReverbSend();
  const noiseBuffer = bus.getWhiteNoiseBuffer();
  if (!ctx || !sfxGain) return;
  const now = ctx.currentTime;

  // Stone chisel transient
  if (noiseBuffer) {
    const snap = ctx.createBufferSource();
    snap.buffer = noiseBuffer;
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = 2800;
    bp.Q.value = 2.4;
    const ng = ctx.createGain();
    ng.gain.setValueAtTime(0.0005, now);
    ng.gain.linearRampToValueAtTime(0.16, now + 0.004);
    ng.gain.exponentialRampToValueAtTime(0.0005, now + 0.06);
    snap.connect(bp);
    bp.connect(ng);
    ng.connect(sfxGain);
    snap.start(now, Math.random() * 0.5);
    snap.stop(now + 0.07);
  }

  // Runic crystalline harmonic bloom (E5 -> B5 -> E6)
  [659.25, 987.77, 1318.51].forEach((freq, idx) => {
    const t = now + 0.02 + idx * 0.055;
    const o = ctx.createOscillator();
    o.type = idx === 2 ? 'sine' : 'triangle';
    o.frequency.setValueAtTime(freq, t);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0005, t);
    g.gain.linearRampToValueAtTime(idx === 2 ? 0.13 : 0.11, t + 0.01);
    g.gain.exponentialRampToValueAtTime(0.0005, t + 0.65);
    o.connect(g);
    g.connect(sfxGain);
    if (sfxReverbSend) g.connect(sfxReverbSend);
    o.start(t);
    o.stop(t + 0.7);
  });
}

/**
 * Bright metallic Écus coin clink cascade for merchant trades, quest payouts & inn tabs.
 */
export function synthCoins(bus: AudioContextBus): void {
  const ctx = bus.ensureReady();
  const sfxGain = bus.getBusGain('sfx');
  const sfxReverbSend = bus.getSfxReverbSend();
  if (!ctx || !sfxGain) return;
  const now = ctx.currentTime;

  // Three staggered metallic coin strikes with inharmonic silver/brass overtones
  const strikes = [
    { delay: 0.0, baseFreq: 2320, peak: 0.12 },
    { delay: 0.065, baseFreq: 2790, peak: 0.14 },
    { delay: 0.125, baseFreq: 3180, peak: 0.11 },
  ];

  strikes.forEach(({ delay, baseFreq, peak }) => {
    const t = now + delay;
    [1.0, 1.51, 2.13].forEach((ratio, idx) => {
      const o = ctx.createOscillator();
      o.type = 'sine';
      o.frequency.setValueAtTime(baseFreq * ratio, t);
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0005, t);
      g.gain.linearRampToValueAtTime(peak / (idx + 1), t + 0.004);
      g.gain.exponentialRampToValueAtTime(0.0005, t + 0.22 - idx * 0.04);
      o.connect(g);
      g.connect(sfxGain);
      if (sfxReverbSend && idx === 0) g.connect(sfxReverbSend);
      o.start(t);
      o.stop(t + 0.25);
    });
  });
}

/**
 * Tactile leather strap rustle + solid steel/buckle latch click when equipping weapons or armor.
 */
export function synthEquipGear(bus: AudioContextBus): void {
  const ctx = bus.ensureReady();
  const sfxGain = bus.getBusGain('sfx');
  const pinkNoiseBuffer = bus.getPinkNoiseBuffer();
  if (!ctx || !sfxGain) return;
  const now = ctx.currentTime;

  // Leather / cloth rustle sweep
  if (pinkNoiseBuffer) {
    const rustle = ctx.createBufferSource();
    rustle.buffer = pinkNoiseBuffer;
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(750, now);
    bp.frequency.exponentialRampToValueAtTime(1450, now + 0.09);
    bp.Q.value = 1.6;
    const rg = ctx.createGain();
    rg.gain.setValueAtTime(0.0005, now);
    rg.gain.linearRampToValueAtTime(0.16, now + 0.02);
    rg.gain.exponentialRampToValueAtTime(0.0005, now + 0.12);
    rustle.connect(bp);
    bp.connect(rg);
    rg.connect(sfxGain);
    rustle.start(now, Math.random());
    rustle.stop(now + 0.14);
  }

  // Solid steel buckle / hilt lock thud + metallic ring
  const tLock = now + 0.055;
  const thud = ctx.createOscillator();
  thud.type = 'triangle';
  thud.frequency.setValueAtTime(210, tLock);
  thud.frequency.exponentialRampToValueAtTime(78, tLock + 0.09);
  const tg = ctx.createGain();
  tg.gain.setValueAtTime(0.0005, tLock);
  tg.gain.linearRampToValueAtTime(0.24, tLock + 0.006);
  tg.gain.exponentialRampToValueAtTime(0.0005, tLock + 0.12);
  thud.connect(tg);
  tg.connect(sfxGain);
  thud.start(tLock);
  thud.stop(tLock + 0.14);

  const ring = ctx.createOscillator();
  ring.type = 'sine';
  ring.frequency.setValueAtTime(1480, tLock + 0.01);
  ring.frequency.exponentialRampToValueAtTime(1120, tLock + 0.18);
  const cg = ctx.createGain();
  cg.gain.setValueAtTime(0.0005, tLock + 0.01);
  cg.gain.linearRampToValueAtTime(0.09, tLock + 0.016);
  cg.gain.exponentialRampToValueAtTime(0.0005, tLock + 0.22);
  ring.connect(cg);
  cg.connect(sfxGain);
  ring.start(tLock + 0.01);
  ring.stop(tLock + 0.24);
}

/**
 * Warm hearth bilig sizzle + wooden ladle tap + cozy Breton tavern chime on cooking/ordering a meal.
 */
export function synthCookMeal(bus: AudioContextBus): void {
  const ctx = bus.ensureReady();
  const sfxGain = bus.getBusGain('sfx');
  const sfxReverbSend = bus.getSfxReverbSend();
  const noiseBuffer = bus.getWhiteNoiseBuffer();
  if (!ctx || !sfxGain) return;
  const now = ctx.currentTime;

  // Cast-iron bilig / cauldron sizzle
  if (noiseBuffer) {
    const sizzle = ctx.createBufferSource();
    sizzle.buffer = noiseBuffer;
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(3600, now);
    bp.frequency.exponentialRampToValueAtTime(1900, now + 0.34);
    bp.Q.value = 1.2;
    const sg = ctx.createGain();
    sg.gain.setValueAtTime(0.0005, now);
    sg.gain.linearRampToValueAtTime(0.14, now + 0.04);
    sg.gain.exponentialRampToValueAtTime(0.0005, now + 0.36);
    sizzle.connect(bp);
    bp.connect(sg);
    sg.connect(sfxGain);
    sizzle.start(now, Math.random());
    sizzle.stop(now + 0.4);
  }

  // Warm savory triad (G4 -> B4 -> D5 -> E5)
  [392.0, 493.88, 587.33, 659.25].forEach((freq, idx) => {
    const t = now + 0.1 + idx * 0.06;
    const o = ctx.createOscillator();
    o.type = idx % 2 === 0 ? 'triangle' : 'sine';
    o.frequency.setValueAtTime(freq, t);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0005, t);
    g.gain.linearRampToValueAtTime(0.11, t + 0.018);
    g.gain.exponentialRampToValueAtTime(0.0005, t + 0.52);
    o.connect(g);
    g.connect(sfxGain);
    if (sfxReverbSend) g.connect(sfxReverbSend);
    o.start(t);
    o.stop(t + 0.56);
  });
}

/**
 * Wax-seal parchment snap + solemn Breton two-step journal cadence on Quest accepted/updated/completed.
 */
export function synthQuestUpdate(bus: AudioContextBus): void {
  const ctx = bus.ensureReady();
  const sfxGain = bus.getBusGain('sfx');
  const sfxReverbSend = bus.getSfxReverbSend();
  const noiseBuffer = bus.getWhiteNoiseBuffer();
  if (!ctx || !sfxGain) return;
  const now = ctx.currentTime;

  // Brief parchment flick
  if (noiseBuffer) {
    const flick = ctx.createBufferSource();
    flick.buffer = noiseBuffer;
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(1900, now);
    bp.frequency.exponentialRampToValueAtTime(3200, now + 0.08);
    bp.Q.value = 1.6;
    const fg = ctx.createGain();
    fg.gain.setValueAtTime(0.0005, now);
    fg.gain.linearRampToValueAtTime(0.09, now + 0.015);
    fg.gain.exponentialRampToValueAtTime(0.0005, now + 0.11);
    flick.connect(bp);
    bp.connect(fg);
    fg.connect(sfxGain);
    flick.start(now, Math.random());
    flick.stop(now + 0.13);
  }

  // Solemn Breton journal motif (A4 -> D5 -> F#5)
  const motif = [
    { freq: 440.0, delay: 0.04, dur: 0.34, gain: 0.11 },
    { freq: 587.33, delay: 0.13, dur: 0.42, gain: 0.13 },
    { freq: 739.99, delay: 0.24, dur: 0.72, gain: 0.14 },
  ];
  motif.forEach(({ freq, delay, dur, gain }) => {
    const t = now + delay;
    const o = ctx.createOscillator();
    o.type = 'triangle';
    o.frequency.setValueAtTime(freq, t);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0005, t);
    g.gain.linearRampToValueAtTime(gain, t + 0.016);
    g.gain.exponentialRampToValueAtTime(0.0005, t + dur);
    o.connect(g);
    g.connect(sfxGain);
    if (sfxReverbSend) g.connect(sfxReverbSend);
    o.start(t);
    o.stop(t + dur + 0.04);
  });
}

