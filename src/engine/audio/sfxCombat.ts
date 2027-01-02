// ============================================================================
// PENN-AR-BED — COMBAT, SPELL & QTE PROCEDURAL SFX SYNTHESIZERS
// All procedural combat audio routed through the `sfx` bus (+ cliffside reverb).
// ============================================================================

import type { AudioContextBus } from './audioContextBus';

/**
 * Visceral weighted medieval steel & leather weapon swing.
 */
export function synthSwing(bus: AudioContextBus, heavy = false): void {
  const ctx = bus.ensureReady();
  const sfxGain = bus.getBusGain('sfx');
  const noiseBuffer = bus.getWhiteNoiseBuffer();
  const pinkNoiseBuffer = bus.getPinkNoiseBuffer();
  if (!ctx || !sfxGain || !noiseBuffer || !pinkNoiseBuffer) return;

  const now = ctx.currentTime;
  const dur = heavy ? 0.38 : 0.22;

  // 1. Deep weighted air-displacement whoosh
  const bodySrc = ctx.createBufferSource();
  bodySrc.buffer = pinkNoiseBuffer;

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
  bodyGain.connect(sfxGain);
  bodySrc.start(now);
  bodySrc.stop(now + dur + 0.03);

  // 2. Crisp steel blade edge air-cut hiss
  const edgeSrc = ctx.createBufferSource();
  edgeSrc.buffer = noiseBuffer;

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
  edgeGain.connect(sfxGain);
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
    hGain.connect(sfxGain);
    heft.start(now);
    heft.stop(now + 0.18);
  }
}

/**
 * Heavy Soulsborne bone/stone/steel impact crunch.
 */
export function synthHit(bus: AudioContextBus): void {
  const ctx = bus.ensureReady();
  const sfxGain = bus.getBusGain('sfx');
  const sfxReverbSend = bus.getSfxReverbSend();
  const noiseBuffer = bus.getWhiteNoiseBuffer();
  const pinkNoiseBuffer = bus.getPinkNoiseBuffer();
  if (!ctx || !sfxGain || !noiseBuffer || !pinkNoiseBuffer) return;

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
  subGain.connect(sfxGain);
  sub.start(now);
  sub.stop(now + 0.24);

  // 2. Heavy bone & granite crunch noise burst
  const crunch = ctx.createBufferSource();
  crunch.buffer = pinkNoiseBuffer;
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
  crunchGain.connect(sfxGain);
  crunch.start(now);
  crunch.stop(now + 0.18);

  // 3. Sharp armor/blade crack transient
  const crack = ctx.createBufferSource();
  crack.buffer = noiseBuffer;
  const crackBp = ctx.createBiquadFilter();
  crackBp.type = 'bandpass';
  crackBp.frequency.value = 2150;
  crackBp.Q.value = 1.6;

  const crackGain = ctx.createGain();
  crackGain.gain.setValueAtTime(0.24, now);
  crackGain.gain.exponentialRampToValueAtTime(0.001, now + 0.065);

  crack.connect(crackBp);
  crackBp.connect(crackGain);
  crackGain.connect(sfxGain);
  if (sfxReverbSend) crackGain.connect(sfxReverbSend);
  crack.start(now);
  crack.stop(now + 0.08);
}

/**
 * Iconic Demon's Souls / Dark Souls deep metallic steel-bell parry resonance + visceral sub-bass drop!
 */
export function synthPerfectParry(bus: AudioContextBus): void {
  const ctx = bus.ensureReady();
  const sfxGain = bus.getBusGain('sfx');
  const sfxReverbSend = bus.getSfxReverbSend();
  const noiseBuffer = bus.getWhiteNoiseBuffer();
  if (!ctx || !sfxGain || !noiseBuffer) return;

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
  subGain.connect(sfxGain);
  if (sfxReverbSend) subGain.connect(sfxReverbSend);
  subDrop.start(now);
  subDrop.stop(now + 0.56);

  // 2. Forged-steel clash transient
  const clash = ctx.createBufferSource();
  clash.buffer = noiseBuffer;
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
  clashGain.connect(sfxGain);
  if (sfxReverbSend) clashGain.connect(sfxReverbSend);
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
    g.connect(sfxGain);
    if (sfxReverbSend) g.connect(sfxReverbSend);
    osc.start(now);
    osc.stop(now + decay + 0.04);
  });
}

/**
 * Crisp high-resonance metallic steel ring layered over perfect parries for V14 punch.
 */
export function synthParryFlashAccent(bus: AudioContextBus): void {
  const ctx = bus.ensureReady();
  const sfxGain = bus.getBusGain('sfx');
  const sfxReverbSend = bus.getSfxReverbSend();
  if (!ctx || !sfxGain) return;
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
    g.connect(sfxGain);
    if (sfxReverbSend) g.connect(sfxReverbSend);
    o.start(now);
    o.stop(now + 0.39);
  });
}

/**
 * Tight low-end sub punch fired on hit-stop impact frames for weighty combat feedback.
 */
export function synthHitStopPunch(bus: AudioContextBus, heavy = false): void {
  const ctx = bus.ensureReady();
  const sfxGain = bus.getBusGain('sfx');
  if (!ctx || !sfxGain) return;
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
  g.connect(sfxGain);
  sub.start(now);
  sub.stop(now + 0.24);
}

/**
 * Dramatic crisp ink-frame snap + sub punch for 2.5D BD battle impact frames.
 */
export function synthImpactFrame(bus: AudioContextBus): void {
  const ctx = bus.ensureReady();
  const sfxGain = bus.getBusGain('sfx');
  const noiseBuffer = bus.getWhiteNoiseBuffer();
  if (!ctx || !sfxGain || !noiseBuffer) return;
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
  sg.connect(sfxGain);
  sub.start(now);
  sub.stop(now + 0.2);

  const snap = ctx.createBufferSource();
  snap.buffer = noiseBuffer;
  const hp = ctx.createBiquadFilter();
  hp.type = 'highpass';
  hp.frequency.value = 1800;
  const ng = ctx.createGain();
  ng.gain.setValueAtTime(0.0005, now);
  ng.gain.linearRampToValueAtTime(0.18, now + 0.003);
  ng.gain.exponentialRampToValueAtTime(0.0005, now + 0.075);
  snap.connect(hp);
  hp.connect(ng);
  ng.connect(sfxGain);
  snap.start(now, 0.1);
  snap.stop(now + 0.09);
}

/**
 * Quick cloth & air-evade dodge whoosh.
 */
export function synthDodge(bus: AudioContextBus): void {
  const ctx = bus.ensureReady();
  const sfxGain = bus.getBusGain('sfx');
  const pinkNoiseBuffer = bus.getPinkNoiseBuffer();
  if (!ctx || !sfxGain || !pinkNoiseBuffer) return;

  const now = ctx.currentTime;
  const src = ctx.createBufferSource();
  src.buffer = pinkNoiseBuffer;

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
  gain.connect(sfxGain);
  src.start(now);
  src.stop(now + 0.28);
}

/**
 * FF7-style cinematic slow-motion impact:
 * - Deep time-dilation bass drop (95 Hz -> 34 Hz sub-sweep)
 * - Airy reverse-whoosh suction leading into the impact apex
 * - Crisp forged-steel / granite impact transient blooming in cove reverb
 */
export function synthSlowMoImpact(bus: AudioContextBus, heavy = false): void {
  const ctx = bus.ensureReady();
  const sfxGain = bus.getBusGain('sfx');
  const sfxReverbSend = bus.getSfxReverbSend();
  const noiseBuffer = bus.getWhiteNoiseBuffer();
  const pinkNoiseBuffer = bus.getPinkNoiseBuffer();
  if (!ctx || !sfxGain || !noiseBuffer || !pinkNoiseBuffer) return;

  const now = ctx.currentTime;
  const dropDur = heavy ? 0.68 : 0.48;

  // 1. Airy reverse-whoosh time-dilation suction (0..95ms)
  const whoosh = ctx.createBufferSource();
  whoosh.buffer = pinkNoiseBuffer;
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
  wGain.connect(sfxGain);
  if (sfxReverbSend) wGain.connect(sfxReverbSend);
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
  subGain.connect(sfxGain);
  if (sfxReverbSend) subGain.connect(sfxReverbSend);
  sub.start(impactTime);
  sub.stop(impactTime + dropDur + 0.16);

  // 3. Crisp steel/stone impact crunch transient
  const crack = ctx.createBufferSource();
  crack.buffer = noiseBuffer;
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
  cGain.connect(sfxGain);
  if (sfxReverbSend) cGain.connect(sfxReverbSend);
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
    rGain.connect(sfxGain);
    if (sfxReverbSend) rGain.connect(sfxReverbSend);
    ring.start(impactTime);
    ring.stop(impactTime + 0.8);
  }
}

/**
 * Class-themed elemental spell cast SFX (Granit / Écume / Barde / Ombrier).
 */
export function synthSpell(bus: AudioContextBus, classId: string): void {
  const ctx = bus.ensureReady();
  const sfxGain = bus.getBusGain('sfx');
  const sfxReverbSend = bus.getSfxReverbSend();
  const noiseBuffer = bus.getWhiteNoiseBuffer();
  if (!ctx || !sfxGain || !noiseBuffer) return;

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
    subGain.connect(sfxGain);
    if (sfxReverbSend) subGain.connect(sfxReverbSend);
    sub.start(now);
    sub.stop(now + 0.8);

    const chime = ctx.createOscillator();
    chime.type = 'triangle';
    chime.frequency.setValueAtTime(440, now + 0.03);
    const chimeGain = ctx.createGain();
    chimeGain.gain.setValueAtTime(0.16, now + 0.03);
    chimeGain.gain.exponentialRampToValueAtTime(0.001, now + 0.92);
    chime.connect(chimeGain);
    chimeGain.connect(sfxGain);
    if (sfxReverbSend) chimeGain.connect(sfxReverbSend);
    chime.start(now + 0.03);
    chime.stop(now + 0.95);
  } else if (classId === 'passeur-ecume') {
    // Storm foam rush whoosh + cold sea spray shimmer
    const src = ctx.createBufferSource();
    src.buffer = noiseBuffer;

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
    gain.connect(sfxGain);
    if (sfxReverbSend) gain.connect(sfxReverbSend);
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
      gain.connect(sfxGain);
      if (sfxReverbSend) gain.connect(sfxReverbSend);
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
      gain.connect(sfxGain);
      if (sfxReverbSend) gain.connect(sfxReverbSend);
      osc.start(now);
      osc.stop(now + 1.25);
    });
  }
}

/**
 * Atmospheric rising dark-fantasy elemental spell charge tailored to each Breton class.
 */
export function synthSpellCharge(bus: AudioContextBus, classId: string): void {
  const ctx = bus.ensureReady();
  const sfxGain = bus.getBusGain('sfx');
  const sfxReverbSend = bus.getSfxReverbSend();
  const pinkNoiseBuffer = bus.getPinkNoiseBuffer();
  if (!ctx || !sfxGain || !pinkNoiseBuffer) return;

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
    hGain.connect(sfxGain);
    if (sfxReverbSend) hGain.connect(sfxReverbSend);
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
    rGain.connect(sfxGain);
    if (sfxReverbSend) rGain.connect(sfxReverbSend);
    rune.start(now);
    rune.stop(now + dur + 0.2);
  } else if (classId === 'passeur-ecume') {
    // Swirling Atlantic gale rush + storm-forged harpoon harmonic glint
    const wind = ctx.createBufferSource();
    wind.buffer = pinkNoiseBuffer;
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
    wGain.connect(sfxGain);
    if (sfxReverbSend) wGain.connect(sfxReverbSend);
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
    gGain.connect(sfxGain);
    if (sfxReverbSend) gGain.connect(sfxReverbSend);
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
      g.connect(sfxGain);
      if (sfxReverbSend) g.connect(sfxReverbSend);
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
      g.connect(sfxGain);
      if (sfxReverbSend) g.connect(sfxReverbSend);
      osc.start(now);
      osc.stop(now + dur + 0.22);
    });

    const mist = ctx.createBufferSource();
    mist.buffer = pinkNoiseBuffer;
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
    mGain.connect(sfxGain);
    if (sfxReverbSend) mGain.connect(sfxReverbSend);
    mist.start(now);
    mist.stop(now + dur + 0.18);
  }
}

/**
 * Chilling low dissonant abyssal brass-horn + spectral shriek cue for Crimson Unblockable
 * Dodge-Only boss attacks — unmistakable by ear vs. the high crystalline gold parry ping!
 */
export function synthCrimsonTelegraph(bus: AudioContextBus): void {
  const ctx = bus.ensureReady();
  const sfxGain = bus.getBusGain('sfx');
  const sfxReverbSend = bus.getSfxReverbSend();
  const pinkNoiseBuffer = bus.getPinkNoiseBuffer();
  if (!ctx || !sfxGain || !pinkNoiseBuffer) return;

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
  hornBus.connect(sfxGain);
  if (sfxReverbSend) hornBus.connect(sfxReverbSend);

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
  shriekSrc.buffer = pinkNoiseBuffer;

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
  shriekGain.connect(sfxGain);
  if (sfxReverbSend) shriekGain.connect(sfxReverbSend);
  shriekSrc.start(now);
  shriekSrc.stop(now + 0.52);
}

/**
 * Taut amber clockwork/bowed-iron feint hitch cue when an enemy pauses mid-windup.
 */
export function synthFeintStutterCue(bus: AudioContextBus): void {
  const ctx = bus.ensureReady();
  const sfxGain = bus.getBusGain('sfx');
  const sfxReverbSend = bus.getSfxReverbSend();
  if (!ctx || !sfxGain) return;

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
    g.connect(sfxGain);
    if (sfxReverbSend) g.connect(sfxReverbSend);
    osc.start(t);
    osc.stop(t + 0.11);
  });
}

/**
 * Crisp flash snap fired right as the parry/dodge sweet-spot opens.
 */
export function synthStrikeImpactCue(bus: AudioContextBus, isCrimson = false): void {
  const ctx = bus.ensureReady();
  const sfxGain = bus.getBusGain('sfx');
  const noiseBuffer = bus.getWhiteNoiseBuffer();
  if (!ctx || !sfxGain || !noiseBuffer) return;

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
  g.connect(sfxGain);
  osc.start(now);
  osc.stop(now + 0.12);

  const snap = ctx.createBufferSource();
  snap.buffer = noiseBuffer;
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
  sGain.connect(sfxGain);
  snap.start(now);
  snap.stop(now + 0.075);
}

/**
 * Dual-beat tension heartbeat used during Sang-Froid QTE.
 */
export function synthHeartbeat(bus: AudioContextBus): void {
  const ctx = bus.ensureReady();
  const sfxGain = bus.getBusGain('sfx');
  if (!ctx || !sfxGain) return;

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
    gain.connect(sfxGain);
    osc.start(t);
    osc.stop(t + 0.2);
  });
}
