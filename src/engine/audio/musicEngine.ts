export type MusicTheme = 'menu' | 'exploration' | 'battle';
type ChoirVowel = 'Ah' | 'Oo' | 'Eh';

interface ThemeBus {
  dry: GainNode;
  wet: GainNode;
  dryFade: GainNode;
  wetFade: GainNode;
  filter: BiquadFilterNode;
}

interface SchedulerState {
  active: boolean;
  step: number;
  nextStepTime: number;
  fadeOutAt: number | null;
}

interface ExplorationBar {
  bass: number; // MIDI note
  organChord: number[]; // Liturgical pipe organ voicing
  choirNotes: number[]; // Bass-tenor gothic choir voicing
  choirVowel: ChoirVowel;
  choirMorphTo?: ChoirVowel;
  pianoNotes: number[]; // Sparse weeping dark felt piano notes
  harpNotes: number[]; // Karplus-Strong Celtic harp notes
}

interface BattleBar {
  root: number; // Low bass/timpani MIDI root (D2..C3 range, timpani uses D2..A2)
  timpaniPitch: number; // Resonant timpani MIDI note (31..43)
  organChord: number[]; // Massive pipe organ chord
  celloArp: number[]; // 6 eighth-note driving baroque cello/harpsichord waltz arpeggio
  harpsichordNotes: number[]; // 12 sixteenth-note antique harpsichord figure
  bassChoir: number[]; // Ominous low bass choir notes
  choirVowel: ChoirVowel;
}

interface SoloCelloEvent {
  step: number;
  midi: number;
  fromMidi?: number; // True portamento pitch-slide origin!
  len16: number;
  vel: number;
}

interface SopranoEvent {
  step: number;
  midi: number;
  len16: number;
  vel: number;
  vowel: ChoirVowel;
  morphTo?: ChoirVowel;
  doubleCello?: boolean;
}

const CROSSFADE_SEC = 1.4;
const LOOKAHEAD_MS = 50;
const SCHEDULE_AHEAD_SEC = 0.22;

// Theme 1: "Lamentation de Penn-ar-Bed" (58 BPM, 4/4, 24-bar liturgical cycle in D Phrygian / D Harmonic Minor)
const EXPLORATION_BPM = 58;
const EXPLORATION_STEP_SEC = 60 / EXPLORATION_BPM / 4; // 16th note (~0.2586s)
const EXPLORATION_TOTAL_STEPS = 24 * 16; // 384 steps (~99.3s seamless cycle)

// Theme 2: "Requiem de l'Annwn" (3/4 Gothic Waltz of Doom at 132 BPM quarter / 44 BPM bar pulse, 16 bars)
const BATTLE_BPM = 132;
const BATTLE_STEP_SEC = 60 / BATTLE_BPM / 4; // 16th note (~0.1136s), 12 steps per 3/4 bar
const BATTLE_STEPS_PER_BAR = 12;
const BATTLE_TOTAL_STEPS = 16 * BATTLE_STEPS_PER_BAR; // 192 steps

// Authentic 3-formant vocal bank (Hz, Q, relative gain)
const CHOIR_FORMANTS: Record<ChoirVowel, ReadonlyArray<readonly [number, number, number]>> = {
  Ah: [
    [650, 4.4, 1.0],
    [1100, 5.4, 0.62],
    [2600, 6.8, 0.2],
  ],
  Oo: [
    [320, 4.2, 1.0],
    [780, 5.2, 0.44],
    [2350, 6.4, 0.14],
  ],
  Eh: [
    [480, 4.5, 1.0],
    [1750, 5.6, 0.48],
    [2450, 6.6, 0.18],
  ],
};

// Inharmonic bronze church bell partial ratios (hum, prime, tierce, quint, nominal, superquint, octave)
const ABBEY_BELL_PARTIALS: ReadonlyArray<readonly [number, number, number]> = [
  [0.5, 0.52, 6.2],
  [1.0, 0.48, 5.0],
  [1.183, 0.34, 4.1],
  [1.506, 0.22, 3.2],
  [2.0, 0.26, 2.7],
  [2.514, 0.12, 2.0],
  [3.011, 0.08, 1.5],
];

function midiToHz(midi: number): number {
  return 440 * Math.pow(2, (midi - 69) / 12);
}

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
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

/**
 * Warm analog soft-saturation curve (gentle tube/tape tanh warmth, zero harsh clipping).
 */
function createAnalogWarmthCurve(drive = 1.45, samples = 1024): Float32Array<ArrayBuffer> {
  const curve = new Float32Array(new ArrayBuffer(samples * 4));
  const norm = Math.tanh(drive);
  for (let i = 0; i < samples; i++) {
    const x = (i * 2) / (samples - 1) - 1;
    curve[i] = Math.tanh(x * drive) / norm;
  }
  return curve;
}

// ============================================================================
// SCORE 1 — "LAMENTATION DE PENN-AR-BED" (24 Bars, 58 BPM, D Phrygian / D Minor)
// Firelink Shrine solitude meets storm-lashed 14th-century Finistère abbey
// ============================================================================
// Core 8-bar progression repeated across 3 evolving orchestral cycles:
// Dm -> Eb/D -> Gm/D -> A7b9 -> Bbmaj7 -> Gm9 -> Eø7 -> A7
const EXPLORATION_CORE_8: ExplorationBar[] = [
  // 0: Dm
  {
    bass: 38, // D2
    organChord: [38, 45, 50, 53],
    choirNotes: [50, 53, 57],
    choirVowel: 'Oo',
    choirMorphTo: 'Ah',
    pianoNotes: [50, 57, 62, 65],
    harpNotes: [62, 65, 69, 74],
  },
  // 1: Eb/D (haunting Phrygian b2 tension over D pedal!)
  {
    bass: 38,
    organChord: [38, 46, 51, 55],
    choirNotes: [51, 55, 58],
    choirVowel: 'Oo',
    pianoNotes: [51, 58, 63, 67],
    harpNotes: [63, 67, 70, 75],
  },
  // 2: Gm/D
  {
    bass: 38,
    organChord: [38, 43, 50, 55],
    choirNotes: [50, 55, 58],
    choirVowel: 'Oo',
    choirMorphTo: 'Eh',
    pianoNotes: [43, 50, 58, 62],
    harpNotes: [62, 67, 70, 74],
  },
  // 3: A7b9 (liturgical dominant sigh)
  {
    bass: 33, // A1
    organChord: [33, 45, 52, 55, 58],
    choirNotes: [49, 55, 58],
    choirVowel: 'Ah',
    choirMorphTo: 'Oo',
    pianoNotes: [45, 52, 55, 61],
    harpNotes: [61, 64, 67, 70],
  },
  // 4: Bbmaj7
  {
    bass: 34, // Bb1
    organChord: [34, 46, 53, 57],
    choirNotes: [50, 53, 57],
    choirVowel: 'Ah',
    pianoNotes: [46, 53, 57, 62],
    harpNotes: [62, 65, 69, 70],
  },
  // 5: Gm9
  {
    bass: 31, // G1
    organChord: [31, 43, 50, 53, 58],
    choirNotes: [50, 53, 58],
    choirVowel: 'Oo',
    pianoNotes: [43, 50, 57, 58],
    harpNotes: [62, 65, 67, 70],
  },
  // 6: Eø7 (ancient Breton sorrow)
  {
    bass: 40, // E2
    organChord: [40, 46, 52, 55],
    choirNotes: [50, 52, 58],
    choirVowel: 'Eh',
    choirMorphTo: 'Oo',
    pianoNotes: [46, 52, 55, 62],
    harpNotes: [62, 64, 67, 70],
  },
  // 7: A7 (solemn cadence back to Dm)
  {
    bass: 33, // A1
    organChord: [33, 45, 52, 55, 61],
    choirNotes: [49, 52, 55],
    choirVowel: 'Oo',
    pianoNotes: [45, 52, 55, 61],
    harpNotes: [61, 64, 67, 69],
  },
];

// Mournful Solo Tragic Cello "Gwerz" with true portamento semitone slides across 24 bars
const EXPLORATION_SOLO_CELLO: ReadonlyArray<SoloCelloEvent> = [
  // Cycle 1 (Bars 0-7): Sparse devastating Phrygian lament (D3 -> F3 -> E3 -> Eb3 -> D3)
  { step: 8, midi: 50, len16: 10, vel: 0.66 }, // D3
  { step: 18, midi: 53, fromMidi: 50, len16: 8, vel: 0.72 }, // -> F3
  { step: 26, midi: 52, fromMidi: 53, len16: 6, vel: 0.64 }, // -> E3
  { step: 32, midi: 51, fromMidi: 52, len16: 10, vel: 0.7 }, // -> Eb3 (Phrygian tear!)
  { step: 42, midi: 50, fromMidi: 51, len16: 10, vel: 0.62 }, // -> D3

  // A2 -> Bb2 -> G2 -> F2 -> E2 -> D2 descent (bars 3-7)
  { step: 56, midi: 45, len16: 8, vel: 0.64 }, // A2
  { step: 64, midi: 46, fromMidi: 45, len16: 12, vel: 0.72 }, // -> Bb2 (over Bbmaj7)
  { step: 76, midi: 50, len16: 4, vel: 0.66 }, // D3
  { step: 80, midi: 43, fromMidi: 46, len16: 10, vel: 0.68 }, // -> G2 (over Gm9)
  { step: 90, midi: 41, len16: 6, vel: 0.62 }, // F2
  { step: 96, midi: 40, fromMidi: 41, len16: 10, vel: 0.68 }, // -> E2 (over Eø7)
  { step: 106, midi: 49, fromMidi: 45, len16: 10, vel: 0.66 }, // -> C#3 sigh over A7
  { step: 116, midi: 45, len16: 8, vel: 0.56 }, // A2

  // Cycle 2 (Bars 8-15): Answering higher phrase intertwining with hushed male Gothic Choir
  { step: 132, midi: 57, len16: 12, vel: 0.74 }, // A3
  { step: 144, midi: 58, fromMidi: 57, len16: 10, vel: 0.78 }, // -> Bb3 (Phrygian weep over Eb/D)
  { step: 154, midi: 55, len16: 6, vel: 0.68 }, // G3
  { step: 160, midi: 58, fromMidi: 55, len16: 8, vel: 0.74 }, // -> Bb3 (over Gm/D)
  { step: 168, midi: 57, fromMidi: 58, len16: 8, vel: 0.7 }, // -> A3
  { step: 176, midi: 55, len16: 8, vel: 0.72 }, // G3 (over A7b9)
  { step: 184, midi: 52, fromMidi: 55, len16: 8, vel: 0.64 }, // -> E3
  { step: 192, midi: 57, fromMidi: 53, len16: 14, vel: 0.8 }, // -> A3 (over Bbmaj7)
  { step: 208, midi: 55, len16: 10, vel: 0.74 }, // G3 (over Gm9)
  { step: 218, midi: 53, fromMidi: 55, len16: 6, vel: 0.68 }, // -> F3
  { step: 224, midi: 52, fromMidi: 53, len16: 12, vel: 0.74 }, // -> E3 (over Eø7)
  { step: 240, midi: 55, fromMidi: 52, len16: 8, vel: 0.72 }, // -> G3 (over A7)
  { step: 248, midi: 52, fromMidi: 55, len16: 8, vel: 0.64 }, // -> E3

  // Cycle 3 (Bars 16-23): Heartbreaking abbey climax fading gently back into fog
  { step: 256, midi: 62, fromMidi: 57, len16: 12, vel: 0.84 }, // -> D4!
  { step: 268, midi: 63, fromMidi: 62, len16: 4, vel: 0.78 }, // -> Eb4!
  { step: 272, midi: 62, fromMidi: 63, len16: 10, vel: 0.82 }, // -> D4
  { step: 282, midi: 58, len16: 6, vel: 0.74 }, // Bb3
  { step: 288, midi: 55, fromMidi: 58, len16: 12, vel: 0.78 }, // -> G3
  { step: 304, midi: 58, fromMidi: 55, len16: 8, vel: 0.78 }, // -> Bb3 (b9 over A7b9!)
  { step: 312, midi: 57, fromMidi: 58, len16: 8, vel: 0.72 }, // -> A3
  { step: 320, midi: 65, fromMidi: 62, len16: 12, vel: 0.86 }, // -> F4 (peak over Bbmaj7!)
  { step: 332, midi: 62, len16: 4, vel: 0.74 }, // D4
  { step: 336, midi: 58, fromMidi: 62, len16: 12, vel: 0.76 }, // -> Bb3 (over Gm9)
  { step: 352, midi: 55, len16: 8, vel: 0.7 }, // G3 (over Eø7)
  { step: 360, midi: 52, fromMidi: 55, len16: 8, vel: 0.64 }, // -> E3
  { step: 368, midi: 51, fromMidi: 52, len16: 8, vel: 0.62 }, // -> Eb3 dying sigh
  { step: 376, midi: 50, fromMidi: 51, len16: 8, vel: 0.54 }, // -> D3 (resolves smoothly to bar 0)
];

// ============================================================================
// SCORE 2 — "REQUIEM DE L'ANNWN" (16 Bars, 3/4 Gothic Waltz of Doom, 132 BPM)
// Dark Souls 3 Main Theme / Abyss Watchers tragic orchestral grandeur
// Progression:
//   0-3: Dm -> Bb -> Gm -> A7
//   4-7: Dm -> C -> Bb -> A7b9
//   8-11: Gm -> Dm/F -> Eb -> A7
//   12-15: Bb -> Gm -> Eø7 -> A7
// ============================================================================
const BATTLE_BARS: BattleBar[] = [
  // Bar 0: Dm
  {
    root: 38,
    timpaniPitch: 38, // D2
    organChord: [38, 45, 50, 53, 57],
    celloArp: [50, 53, 57, 62, 57, 53],
    harpsichordNotes: [62, 65, 69, 74, 69, 65, 62, 65, 69, 74, 72, 69],
    bassChoir: [38, 45, 50],
    choirVowel: 'Oo',
  },
  // Bar 1: Bb
  {
    root: 34,
    timpaniPitch: 34, // Bb1
    organChord: [34, 46, 50, 53, 58],
    celloArp: [46, 50, 53, 58, 53, 50],
    harpsichordNotes: [62, 65, 70, 74, 70, 65, 62, 65, 70, 74, 70, 69],
    bassChoir: [34, 46, 50],
    choirVowel: 'Ah',
  },
  // Bar 2: Gm
  {
    root: 31,
    timpaniPitch: 31, // G1
    organChord: [31, 43, 50, 55, 58],
    celloArp: [43, 46, 50, 55, 58, 55],
    harpsichordNotes: [67, 70, 74, 79, 74, 70, 67, 70, 74, 77, 74, 70],
    bassChoir: [43, 50, 55],
    choirVowel: 'Oo',
  },
  // Bar 3: A7
  {
    root: 33,
    timpaniPitch: 33, // A1
    organChord: [33, 45, 52, 55, 61],
    celloArp: [45, 49, 52, 55, 61, 55],
    harpsichordNotes: [64, 67, 69, 73, 76, 73, 69, 73, 76, 79, 76, 73],
    bassChoir: [45, 49, 55],
    choirVowel: 'Ah',
  },

  // Bar 4: Dm
  {
    root: 38,
    timpaniPitch: 38,
    organChord: [38, 45, 50, 53, 62],
    celloArp: [50, 57, 62, 65, 62, 57],
    harpsichordNotes: [74, 69, 65, 62, 65, 69, 74, 77, 74, 69, 65, 69],
    bassChoir: [38, 45, 53],
    choirVowel: 'Ah',
  },
  // Bar 5: C
  {
    root: 36,
    timpaniPitch: 36, // C2
    organChord: [36, 48, 52, 55, 60],
    celloArp: [48, 52, 55, 60, 55, 52],
    harpsichordNotes: [72, 67, 64, 60, 64, 67, 72, 76, 72, 67, 64, 67],
    bassChoir: [36, 48, 52],
    choirVowel: 'Oo',
  },
  // Bar 6: Bb
  {
    root: 34,
    timpaniPitch: 34,
    organChord: [34, 46, 53, 58, 62],
    celloArp: [46, 53, 58, 62, 58, 53],
    harpsichordNotes: [70, 65, 62, 58, 62, 65, 70, 74, 70, 65, 62, 65],
    bassChoir: [34, 46, 53],
    choirVowel: 'Eh',
  },
  // Bar 7: A7b9 (searing Phrygian dominant!)
  {
    root: 33,
    timpaniPitch: 33,
    organChord: [33, 45, 52, 55, 58, 61],
    celloArp: [45, 52, 55, 58, 61, 58],
    harpsichordNotes: [69, 70, 73, 76, 79, 76, 73, 70, 69, 73, 76, 79],
    bassChoir: [45, 52, 58],
    choirVowel: 'Ah',
  },

  // Bar 8: Gm (Climax Waltz Surge!)
  {
    root: 31,
    timpaniPitch: 31,
    organChord: [31, 43, 50, 55, 58, 62],
    celloArp: [43, 50, 55, 58, 62, 58],
    harpsichordNotes: [67, 70, 74, 79, 82, 79, 74, 70, 67, 74, 79, 74],
    bassChoir: [43, 50, 58],
    choirVowel: 'Ah',
  },
  // Bar 9: Dm/F
  {
    root: 41,
    timpaniPitch: 38,
    organChord: [41, 45, 50, 53, 57, 62],
    celloArp: [41, 50, 53, 57, 62, 57],
    harpsichordNotes: [65, 69, 74, 77, 81, 77, 74, 69, 65, 74, 77, 74],
    bassChoir: [41, 50, 57],
    choirVowel: 'Ah',
  },
  // Bar 10: Eb (Dark Phrygian majesty!)
  {
    root: 39,
    timpaniPitch: 39, // Eb2
    organChord: [39, 46, 51, 55, 58, 63],
    celloArp: [39, 46, 51, 55, 58, 55],
    harpsichordNotes: [63, 67, 70, 75, 79, 75, 70, 67, 63, 70, 75, 70],
    bassChoir: [39, 46, 55],
    choirVowel: 'Eh',
  },
  // Bar 11: A7
  {
    root: 33,
    timpaniPitch: 33,
    organChord: [33, 45, 52, 55, 61, 64],
    celloArp: [45, 52, 55, 61, 64, 61],
    harpsichordNotes: [69, 73, 76, 81, 85, 81, 76, 73, 69, 76, 79, 76],
    bassChoir: [45, 52, 61],
    choirVowel: 'Ah',
  },

  // Bar 12: Bb (Tragic Final Descent)
  {
    root: 34,
    timpaniPitch: 34,
    organChord: [34, 46, 53, 58, 62],
    celloArp: [46, 50, 53, 58, 62, 58],
    harpsichordNotes: [70, 74, 77, 82, 77, 74, 70, 65, 62, 70, 74, 70],
    bassChoir: [34, 46, 58],
    choirVowel: 'Ah',
  },
  // Bar 13: Gm
  {
    root: 31,
    timpaniPitch: 31,
    organChord: [31, 43, 50, 55, 58],
    celloArp: [43, 50, 55, 58, 55, 50],
    harpsichordNotes: [67, 70, 74, 79, 74, 70, 67, 62, 58, 67, 70, 67],
    bassChoir: [43, 50, 55],
    choirVowel: 'Oo',
  },
  // Bar 14: Eø7 (devastating tritone lament)
  {
    root: 40,
    timpaniPitch: 40, // E2
    organChord: [40, 46, 52, 55, 58, 62],
    celloArp: [40, 46, 52, 55, 58, 55],
    harpsichordNotes: [64, 67, 70, 74, 76, 74, 70, 67, 64, 70, 74, 70],
    bassChoir: [40, 46, 52],
    choirVowel: 'Eh',
  },
  // Bar 15: A7 (colossal baroque dominant ramp back to Bar 0!)
  {
    root: 33,
    timpaniPitch: 33,
    organChord: [33, 45, 52, 55, 61, 64],
    celloArp: [45, 49, 52, 55, 61, 64],
    harpsichordNotes: [69, 73, 76, 79, 81, 85, 81, 79, 76, 73, 76, 79],
    bassChoir: [45, 49, 52],
    choirVowel: 'Ah',
  },
];

// Soaring Tragic Soprano Gothic Choir + Solo Cello Battle Theme (12 steps per 3/4 bar)
const BATTLE_SOPRANO_MELODY: ReadonlyArray<SopranoEvent> = [
  // Bars 0-3 (Dm -> Bb -> Gm -> A7): Iconic tragic waltz cry
  { step: 0, midi: 69, len16: 10, vel: 0.78, vowel: 'Ah', doubleCello: true }, // A4
  { step: 12, midi: 70, len16: 8, vel: 0.82, vowel: 'Ah', morphTo: 'Oo', doubleCello: true }, // Bb4
  { step: 20, midi: 69, len16: 4, vel: 0.72, vowel: 'Oo' }, // A4
  { step: 24, midi: 67, len16: 8, vel: 0.8, vowel: 'Oo', morphTo: 'Eh', doubleCello: true }, // G4
  { step: 32, midi: 65, len16: 4, vel: 0.72, vowel: 'Eh' }, // F4
  { step: 36, midi: 64, len16: 12, vel: 0.82, vowel: 'Ah', doubleCello: true }, // E4 (over A7)

  // Bars 4-7 (Dm -> C -> Bb -> A7b9): Rising mournful grandeur
  { step: 48, midi: 74, len16: 10, vel: 0.86, vowel: 'Ah', doubleCello: true }, // D5!
  { step: 60, midi: 72, len16: 8, vel: 0.82, vowel: 'Oo', doubleCello: true }, // C5
  { step: 68, midi: 70, len16: 4, vel: 0.76, vowel: 'Oo' }, // Bb4
  { step: 72, midi: 70, len16: 8, vel: 0.84, vowel: 'Eh', morphTo: 'Ah', doubleCello: true }, // Bb4
  { step: 80, midi: 69, len16: 4, vel: 0.76, vowel: 'Ah' }, // A4
  { step: 84, midi: 70, len16: 6, vel: 0.86, vowel: 'Ah', doubleCello: true }, // Bb4 (b9 anguish!)
  { step: 90, midi: 69, len16: 6, vel: 0.8, vowel: 'Oo' }, // A4

  // Bars 8-11 (Gm -> Dm/F -> Eb -> A7): Colossal Dark Souls 3 Soprano Climax!
  { step: 96, midi: 74, len16: 8, vel: 0.9, vowel: 'Ah', doubleCello: true }, // D5
  { step: 104, midi: 77, len16: 4, vel: 0.92, vowel: 'Ah', doubleCello: true }, // F5!
  { step: 108, midi: 77, len16: 10, vel: 0.95, vowel: 'Ah', morphTo: 'Eh', doubleCello: true }, // F5! (over Dm/F)
  { step: 120, midi: 75, len16: 10, vel: 0.94, vowel: 'Eh', morphTo: 'Ah', doubleCello: true }, // Eb5! (Phrygian majesty!)
  { step: 132, midi: 73, len16: 12, vel: 0.92, vowel: 'Ah', doubleCello: true }, // C#5! (piercing dominant!)

  // Bars 12-15 (Bb -> Gm -> Eø7 -> A7): Devastating descent into cadence
  { step: 144, midi: 74, len16: 10, vel: 0.88, vowel: 'Ah', doubleCello: true }, // D5
  { step: 156, midi: 70, len16: 10, vel: 0.84, vowel: 'Oo', doubleCello: true }, // Bb4
  { step: 168, midi: 70, len16: 6, vel: 0.86, vowel: 'Eh', doubleCello: true }, // Bb4 (over Eø7)
  { step: 174, midi: 67, len16: 6, vel: 0.8, vowel: 'Oo' }, // G4
  { step: 180, midi: 69, len16: 8, vel: 0.88, vowel: 'Ah', doubleCello: true }, // A4
  { step: 188, midi: 73, len16: 4, vel: 0.84, vowel: 'Ah' }, // C#5 -> leads into Bar 0!
];

class MusicEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private dryBus: GainNode | null = null;
  private reverbSend: GainNode | null = null;
  private stingerDry: GainNode | null = null;
  private stingerWet: GainNode | null = null;
  private pinkNoiseBuffer: AudioBuffer | null = null;

  private expBus: ThemeBus | null = null;
  private battleBus: ThemeBus | null = null;

  private expSched: SchedulerState = { active: false, step: 0, nextStepTime: 0, fadeOutAt: null };
  private battleSched: SchedulerState = { active: false, step: 0, nextStepTime: 0, fadeOutAt: null };

  private schedulerTimer: number | null = null;
  private currentTheme: MusicTheme = 'menu';
  private volume = 0.55;
  private muted = false;
  private initialized = false;
  private gestureBound = false;

  // Lookup maps for O(1) melody scheduling
  private expSoloMap = new Map<number, SoloCelloEvent>();
  private battleSopranoMap = new Map<number, SopranoEvent>();

  // Pooled Karplus-Strong physical string synthesis buffers (zero per-note GC!)
  private ksBufferCache = new Map<string, AudioBuffer>();

  constructor() {
    for (const ev of EXPLORATION_SOLO_CELLO) {
      this.expSoloMap.set(ev.step, ev);
    }
    for (const ev of BATTLE_SOPRANO_MELODY) {
      this.battleSopranoMap.set(ev.step, ev);
    }
    this.bindGestureUnlock();
  }

  private bindGestureUnlock(): void {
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

      this.applyThemeGraph(this.currentTheme, true);
      this.startSchedulerLoop();
    }

    if (this.ctx && this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
  }

  private buildAudioGraph(ctx: AudioContext): void {
    // Master Organic Bus:
    // mixSum -> analog soft-saturation -> +3dB @ 115Hz lowshelf -> 4.8kHz silky top roll-off -> compressor -> masterGain
    const mixSum = ctx.createGain();
    mixSum.gain.value = 0.88;

    const analogWarmth = ctx.createWaveShaper();
    analogWarmth.curve = createAnalogWarmthCurve(1.42);
    analogWarmth.oversample = '2x';

    const deepBodyShelf = ctx.createBiquadFilter();
    deepBodyShelf.type = 'lowshelf';
    deepBodyShelf.frequency.value = 115;
    deepBodyShelf.gain.value = 3.0;

    const silkyTopRollOff = ctx.createBiquadFilter();
    silkyTopRollOff.type = 'lowpass';
    silkyTopRollOff.frequency.value = 4800;
    silkyTopRollOff.Q.value = 0.55;

    const compressor = ctx.createDynamicsCompressor();
    compressor.threshold.value = -12;
    compressor.knee.value = 20;
    compressor.ratio.value = 3.0;
    compressor.attack.value = 0.015;
    compressor.release.value = 0.24;

    this.masterGain = ctx.createGain();
    this.masterGain.gain.value = this.muted ? 0 : this.volume;

    mixSum.connect(analogWarmth);
    analogWarmth.connect(deepBodyShelf);
    deepBodyShelf.connect(silkyTopRollOff);
    silkyTopRollOff.connect(compressor);
    compressor.connect(this.masterGain);
    this.masterGain.connect(ctx.destination);

    // Dry bus
    this.dryBus = ctx.createGain();
    this.dryBus.gain.value = 0.78;
    this.dryBus.connect(mixSum);

    // 4.8-second Stone Cathedral Convolution Reverb Bus
    this.reverbSend = ctx.createGain();
    this.reverbSend.gain.value = 1.0;

    const preDelay = ctx.createDelay(0.12);
    preDelay.delayTime.value = 0.032; // 32ms stone-nave pre-delay preserves clarity

    const convolver = ctx.createConvolver();
    convolver.buffer = this.createCathedralImpulseResponse(ctx, 4.8);

    const reverbHp = ctx.createBiquadFilter();
    reverbHp.type = 'highpass';
    reverbHp.frequency.value = 95;

    const reverbLp = ctx.createBiquadFilter();
    reverbLp.type = 'lowpass';
    reverbLp.frequency.value = 2100;

    const reverbReturn = ctx.createGain();
    reverbReturn.gain.value = 0.64;

    this.reverbSend.connect(preDelay);
    preDelay.connect(convolver);
    convolver.connect(reverbHp);
    reverbHp.connect(reverbLp);
    reverbLp.connect(reverbReturn);
    reverbReturn.connect(mixSum);

    // Always-active stinger bus (counter swells, telegraph pings, QTE chimes)
    this.stingerDry = ctx.createGain();
    this.stingerDry.gain.value = 1.0;
    this.stingerDry.connect(this.dryBus);

    this.stingerWet = ctx.createGain();
    this.stingerWet.gain.value = 0.78;
    this.stingerWet.connect(this.reverbSend);

    // Shared 2.0s pink noise buffer for bow rosin, organ wind-chest chiff, choir breath, and wool hammers
    this.pinkNoiseBuffer = this.createPinkNoiseBuffer(ctx, 2.0);

    // Independent theme buses for smooth 1.4s equal-power crossfading
    this.expBus = this.createThemeBus(ctx);
    this.battleBus = this.createThemeBus(ctx);
  }

  private createThemeBus(ctx: AudioContext): ThemeBus {
    const dry = ctx.createGain();
    const wet = ctx.createGain();
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = 4600;
    filter.Q.value = 0.55;

    const dryFade = ctx.createGain();
    dryFade.gain.value = 0;

    const wetFade = ctx.createGain();
    wetFade.gain.value = 0;

    dry.connect(filter);
    filter.connect(dryFade);
    dryFade.connect(this.dryBus!);

    wet.connect(wetFade);
    wetFade.connect(this.reverbSend!);

    return { dry, wet, dryFade, wetFade, filter };
  }

  /**
   * Procedurally synthesizes a 4.8-second dense, dark stereo Stone Cathedral impulse response:
   * - Authentic early granite reflections (12ms-65ms)
   * - Smooth exponentially decaying diffused tail with progressive stone air-absorption lowpass
   * - Zero metallic comb-ringing
   */
  private createCathedralImpulseResponse(ctx: AudioContext, durationSec: number): AudioBuffer {
    const rate = ctx.sampleRate;
    const length = Math.floor(rate * durationSec);
    const buffer = ctx.createBuffer(2, length, rate);

    // Staggered stereo granite early reflection taps (seconds, L amp, R amp)
    const earlyTaps: ReadonlyArray<readonly [number, number, number]> = [
      [0.012, 0.34, 0.2],
      [0.019, -0.22, 0.36],
      [0.027, 0.28, -0.19],
      [0.034, -0.18, 0.27],
      [0.043, 0.23, 0.16],
      [0.051, -0.15, -0.22],
      [0.058, 0.17, -0.14],
      [0.065, -0.12, 0.16],
    ];

    for (let ch = 0; ch < 2; ch++) {
      const data = buffer.getChannelData(ch);
      let lp1 = 0;
      let lp2 = 0;

      for (let i = 0; i < length; i++) {
        const t = i / rate;
        const norm = t / durationSec;

        // Gentle 28ms bloom onset so convolution never clicks or smears crisp attacks
        const onset = Math.min(1, t / 0.028);

        // Two-stage cavernous cathedral decay
        const decay = 0.56 * Math.exp(-t * 1.12) + 0.44 * Math.pow(1 - norm, 2.85);

        // Soft Gaussian-like noise (sum of two uniform draws avoids spiky peaks)
        const noise = (Math.random() + Math.random() - 1) * 0.92;

        // Time-varying stone air absorption: progressively darkens over the 4.8s tail
        const alpha = 0.055 + 0.21 * Math.exp(-t * 1.35);
        lp1 += alpha * (noise - lp1);
        lp2 += alpha * 0.85 * (lp1 - lp2);

        data[i] = lp2 * decay * onset * 0.85;
      }

      // Inject softened early stone reflections
      for (const [tapSec, ampL, ampR] of earlyTaps) {
        const idx = Math.floor(tapSec * rate);
        if (idx >= 1 && idx + 2 < length) {
          const amp = (ch === 0 ? ampL : ampR) * 0.42;
          data[idx - 1] += amp * 0.25;
          data[idx] += amp * 0.55;
          data[idx + 1] += amp * 0.35;
          data[idx + 2] += amp * 0.15;
        }
      }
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
   * Organic micro-timing rubato/humanization (never schedules in the past).
   */
  private humanizeTime(baseTime: number, spreadSec: number): number {
    if (!this.ctx) return baseTime;
    const jitter = (Math.random() * 2 - 1) * spreadSec;
    return Math.max(this.ctx.currentTime + 0.004, baseTime + jitter);
  }

  private humanizeVel(vel: number, spread = 0.07): number {
    return clamp(vel * (1 + (Math.random() * 2 - 1) * spread), 0.02, 1.0);
  }

  public setTheme(theme: MusicTheme): void {
    const changed = theme !== this.currentTheme;
    this.currentTheme = theme;

    if (!this.initialized || !this.ctx) return;
    if (this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    if (!changed && (this.expSched.active || this.battleSched.active)) return;

    this.applyThemeGraph(theme, false);
  }

  private applyThemeGraph(theme: MusicTheme, immediate: boolean): void {
    if (!this.ctx || !this.expBus || !this.battleBus) return;
    const now = this.ctx.currentTime;
    const fadeDur = immediate ? 0.45 : CROSSFADE_SEC;

    if (theme === 'battle') {
      if (!this.battleSched.active || this.battleSched.fadeOutAt !== null) {
        this.battleSched.active = true;
        this.battleSched.step = 0;
        this.battleSched.nextStepTime = now + 0.05;
        this.battleSched.fadeOutAt = null;
      }

      this.rampBusEqualPower(this.battleBus, 1.0, fadeDur, now);
      this.battleBus.filter.frequency.cancelScheduledValues(now);
      this.battleBus.filter.frequency.setTargetAtTime(4700, now, 0.25);

      if (this.expSched.active) {
        this.rampBusEqualPower(this.expBus, 0.0, fadeDur, now);
        this.expSched.fadeOutAt = now + fadeDur + 0.15;
      }
    } else {
      const isMenu = theme === 'menu';
      const targetGain = isMenu ? 0.86 : 1.0;
      const targetCutoff = isMenu ? 2600 : 4500;

      if (!this.expSched.active || this.expSched.fadeOutAt !== null) {
        const wasInactive = !this.expSched.active;
        this.expSched.active = true;
        if (wasInactive || this.expSched.nextStepTime < now) {
          this.expSched.step = 0;
          this.expSched.nextStepTime = now + 0.06;
        }
        this.expSched.fadeOutAt = null;
      }

      this.rampBusEqualPower(this.expBus, targetGain, fadeDur, now);
      this.expBus.filter.frequency.cancelScheduledValues(now);
      this.expBus.filter.frequency.setTargetAtTime(targetCutoff, now, 0.42);

      if (this.battleSched.active) {
        this.rampBusEqualPower(this.battleBus, 0.0, fadeDur, now);
        this.battleSched.fadeOutAt = now + fadeDur + 0.15;
      }
    }
  }

  private rampBusEqualPower(bus: ThemeBus, target: number, durationSec: number, now: number): void {
    const dur = Math.max(0.05, durationSec);
    const startDry = clamp(bus.dryFade.gain.value, 0, 1.2);
    const startWet = clamp(bus.wetFade.gain.value, 0, 1.2);
    const curveDry = createEqualPowerCurve(startDry, target);
    const curveWet = createEqualPowerCurve(startWet, target);

    bus.dryFade.gain.cancelScheduledValues(now);
    bus.wetFade.gain.cancelScheduledValues(now);
    bus.dryFade.gain.setValueAtTime(startDry, now);
    bus.wetFade.gain.setValueAtTime(startWet, now);
    try {
      bus.dryFade.gain.setValueCurveAtTime(curveDry, now + 0.005, dur);
      bus.wetFade.gain.setValueCurveAtTime(curveWet, now + 0.005, dur);
    } catch {
      bus.dryFade.gain.linearRampToValueAtTime(target, now + dur);
      bus.wetFade.gain.linearRampToValueAtTime(target, now + dur);
    }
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
  // LOOKAHEAD SCHEDULER (50ms tick, 220ms lookahead)
  // ============================================================================

  private startSchedulerLoop(): void {
    if (this.schedulerTimer !== null || typeof window === 'undefined') return;
    this.schedulerTimer = window.setInterval(() => this.schedulerTick(), LOOKAHEAD_MS);
  }

  private schedulerTick(): void {
    if (!this.ctx || this.ctx.state !== 'running') return;
    const now = this.ctx.currentTime;

    if (this.expSched.fadeOutAt !== null && now >= this.expSched.fadeOutAt) {
      this.expSched.active = false;
      this.expSched.fadeOutAt = null;
    }
    if (this.battleSched.fadeOutAt !== null && now >= this.battleSched.fadeOutAt) {
      this.battleSched.active = false;
      this.battleSched.fadeOutAt = null;
    }

    if (this.expSched.active && this.expBus) {
      if (this.expSched.nextStepTime < now - 0.25) {
        this.expSched.nextStepTime = now + 0.05;
      }
      while (this.expSched.nextStepTime < now + SCHEDULE_AHEAD_SEC) {
        this.scheduleExplorationStep(this.expSched.step, this.expSched.nextStepTime, this.expBus);
        this.expSched.nextStepTime += EXPLORATION_STEP_SEC;
        this.expSched.step = (this.expSched.step + 1) % EXPLORATION_TOTAL_STEPS;
      }
    }

    if (this.battleSched.active && this.battleBus) {
      if (this.battleSched.nextStepTime < now - 0.25) {
        this.battleSched.nextStepTime = now + 0.05;
      }
      while (this.battleSched.nextStepTime < now + SCHEDULE_AHEAD_SEC) {
        this.scheduleBattleStep(this.battleSched.step, this.battleSched.nextStepTime, this.battleBus);
        this.battleSched.nextStepTime += BATTLE_STEP_SEC;
        this.battleSched.step = (this.battleSched.step + 1) % BATTLE_TOTAL_STEPS;
      }
    }
  }

  // ============================================================================
  // THEME 1: "LAMENTATION DE PENN-AR-BED" (58 BPM, 24 Bars, D Phrygian / Minor)
  // ============================================================================

  private scheduleExplorationStep(step: number, time: number, bus: ThemeBus): void {
    const barIdx = Math.floor(step / 16); // 0..23
    const cycle = Math.floor(barIdx / 8); // 0 = sparse, 1 = choir enters, 2 = cathedral climax
    const stepInBar = step % 16;
    const bar = EXPLORATION_CORE_8[barIdx % 8];
    const isMenu = this.currentTheme === 'menu';

    // 1. Distant Submerged Bronze Abbey Bell ("Le Glas d'Ys") tolling softly every 8 bars
    if (stepInBar === 0 && barIdx % 8 === 0) {
      const bellMidi = cycle === 1 ? 45 : 38; // D2 or A2 distant fog bell
      this.playAbbeyBell(bus, this.humanizeTime(time, 0.012), midiToHz(bellMidi), 0.24);
    }

    // 2. Deep Cathedral Pipe Organ & Contrabass Foundation on beat 1
    if (stepInBar === 0) {
      const organDur = EXPLORATION_STEP_SEC * 15.2;
      if (cycle === 0) {
        // Opening 8 bars: devastating sparse D1/D2 organ pedal + deep contrabass drone
        this.playOrganChord(
          bus,
          this.humanizeTime(time, 0.008),
          [bar.bass, bar.bass + 12],
          organDur,
          isMenu ? 0.2 : 0.25
        );
        this.playStringEnsemble(
          bus,
          this.humanizeTime(time, 0.01),
          midiToHz(bar.bass),
          organDur,
          0.26,
          'sustained'
        );
      } else {
        // Cycles 1 & 2: fuller liturgical organ chord + low string ensemble bed
        const chordSlice = cycle === 2 && !isMenu ? bar.organChord : bar.organChord.slice(0, 3);
        this.playOrganChord(
          bus,
          this.humanizeTime(time, 0.008),
          chordSlice,
          organDur,
          cycle === 2 ? 0.29 : 0.24
        );
        this.playStringEnsemble(
          bus,
          this.humanizeTime(time, 0.009),
          midiToHz(bar.bass),
          organDur,
          cycle === 2 ? 0.34 : 0.28,
          'sustained'
        );
        // Inner warm cello harmony in Cycle 2
        if (cycle === 2 && bar.organChord.length > 2) {
          this.playStringEnsemble(
            bus,
            this.humanizeTime(time + 0.02, 0.01),
            midiToHz(bar.organChord[2]),
            organDur * 0.92,
            0.22,
            'sustained'
          );
        }
      }
    }

    // 3. Tragic Hushed Male Gothic Choir Swells (enters Cycle 1 & blossoms in Cycle 2)
    if (stepInBar === 0 && (cycle === 1 || (cycle === 2 && barIdx < 22))) {
      const choirVel = cycle === 2 ? 0.27 : 0.21;
      const choirDur = EXPLORATION_STEP_SEC * 14.4;
      bar.choirNotes.forEach((midi, idx) => {
        const entryOffset = idx * 0.035;
        this.playChoirVoice(
          bus,
          this.humanizeTime(time + entryOffset, 0.012),
          midiToHz(midi),
          choirDur,
          this.humanizeVel(choirVel * (idx === 0 ? 1.0 : 0.86)),
          bar.choirVowel,
          bar.choirMorphTo
        );
      });
    }

    // 4. Mournful Solo Tragic Cello with true portamento semitone slides
    const soloEv = this.expSoloMap.get(step);
    if (soloEv) {
      const t = this.humanizeTime(time, 0.015); // Expressive ±15ms rubato
      this.playSoloCello(
        bus,
        t,
        midiToHz(soloEv.midi),
        soloEv.len16 * EXPLORATION_STEP_SEC,
        this.humanizeVel(soloEv.vel * (isMenu ? 0.44 : 0.5)),
        soloEv.fromMidi !== undefined ? midiToHz(soloEv.fromMidi) : undefined
      );
    }

    // 5. Sparse Weeping Dark Felt Piano Teardrops
    if (stepInBar === 0 || stepInBar === 6 || stepInBar === 10 || stepInBar === 14) {
      const pIdx =
        stepInBar === 0 ? 0 : stepInBar === 6 ? 1 : stepInBar === 10 ? 2 : 3;
      const pMidi = bar.pianoNotes[pIdx % bar.pianoNotes.length];
      const sparseSkip = cycle === 0 && stepInBar === 14;
      if (!sparseSkip) {
        const vel = stepInBar === 0 ? 0.3 : stepInBar === 10 ? 0.24 : 0.19;
        this.playFeltPianoNote(
          bus,
          this.humanizeTime(time, 0.014),
          midiToHz(pMidi),
          EXPLORATION_STEP_SEC * 10,
          this.humanizeVel(vel * (isMenu ? 0.9 : 1.0))
        );
      }
    }

    // 6. Karplus-Strong Antique Celtic Harp Echoes (ghostly broken Phrygian pearls)
    if (!isMenu && (stepInBar === 4 || stepInBar === 8 || stepInBar === 12)) {
      const hIdx = (stepInBar / 4 - 1 + (barIdx % 2)) % bar.harpNotes.length;
      const harpMidi = bar.harpNotes[hIdx];
      const vel = cycle === 0 ? 0.16 : cycle === 1 ? 0.21 : 0.24;
      this.playPluckedString(
        bus,
        this.humanizeTime(time, 0.012),
        harpMidi,
        'harp',
        this.humanizeVel(vel)
      );
    } else if (isMenu && stepInBar === 8 && barIdx % 2 === 0) {
      this.playPluckedString(
        bus,
        this.humanizeTime(time, 0.014),
        bar.harpNotes[1],
        'harp',
        this.humanizeVel(0.14)
      );
    }
  }

  // ============================================================================
  // THEME 2: "REQUIEM DE L'ANNWN" (3/4 Gothic Waltz of Doom, 132 BPM, 16 Bars)
  // ============================================================================

  private scheduleBattleStep(step: number, time: number, bus: ThemeBus): void {
    const barIdx = Math.floor(step / BATTLE_STEPS_PER_BAR); // 0..15
    const stepInBar = step % BATTLE_STEPS_PER_BAR; // 0..11 (3 beats of 4 sixteenths)
    const bar = BATTLE_BARS[barIdx];
    const isClimax = barIdx >= 8 && barIdx <= 14;
    const isTurnaround = barIdx % 4 === 3;

    // 1. Relentless 3/4 Orchestral Timpani & Contrabass Heartbeat: BOOM - da - da
    if (stepInBar === 0) {
      // Beat 1: Colossal Timpani + Contrabass downbeat!
      this.playTimpani(
        bus,
        this.humanizeTime(time, 0.004),
        midiToHz(bar.timpaniPitch),
        this.humanizeVel(isClimax ? 0.72 : 0.62, 0.05)
      );
      this.playStringEnsemble(
        bus,
        this.humanizeTime(time, 0.004),
        midiToHz(bar.root),
        BATTLE_STEP_SEC * 3.8,
        this.humanizeVel(0.46, 0.05),
        'marcato'
      );
    } else if (stepInBar === 4 || stepInBar === 8) {
      // Beats 2 & 3: Driving waltz marcato cello/contrabass pulse ("- da - da")
      const beatVel = stepInBar === 4 ? 0.34 : 0.31;
      this.playStringEnsemble(
        bus,
        this.humanizeTime(time, 0.004),
        midiToHz(bar.root + 12),
        BATTLE_STEP_SEC * 2.6,
        this.humanizeVel(beatVel, 0.06),
        'marcato'
      );
      // Soft secondary timpani pulse on beat 3 during climax
      if (isClimax && stepInBar === 8) {
        this.playTimpani(
          bus,
          this.humanizeTime(time, 0.005),
          midiToHz(bar.timpaniPitch),
          this.humanizeVel(0.32, 0.06)
        );
      }
    }

    // Dramatic timpani turnaround roll on beat 3 of bars 3, 7, 11, 15
    if (isTurnaround && (stepInBar === 9 || stepInBar === 10 || stepInBar === 11)) {
      const ramp = stepInBar === 9 ? 0.28 : stepInBar === 10 ? 0.38 : 0.52;
      this.playTimpani(bus, this.humanizeTime(time, 0.003), midiToHz(bar.timpaniPitch), ramp);
    }

    // 2. Thunderous Cathedral Pipe Organ Bass Pedals & Gothic Chords on Beat 1
    if (stepInBar === 0) {
      this.playOrganChord(
        bus,
        this.humanizeTime(time, 0.005),
        isClimax ? bar.organChord : bar.organChord.slice(0, 4),
        BATTLE_STEP_SEC * 11.4,
        isClimax ? 0.34 : 0.27
      );
    }

    // 3. Tolling Dark Abbey Bell on key dramatic pillars (Bars 0, 8, 12)
    if (stepInBar === 0 && (barIdx === 0 || barIdx === 8 || barIdx === 12)) {
      const bellMidi = barIdx === 8 ? 43 : barIdx === 12 ? 46 : 38;
      this.playAbbeyBell(bus, this.humanizeTime(time, 0.006), midiToHz(bellMidi), 0.28);
    }

    // 4. Driving 8th-Note Bowed Cello Waltz Arpeggio (steps 0, 2, 4, 6, 8, 10)
    if (stepInBar % 2 === 0) {
      const eighthIdx = stepInBar / 2;
      const arpMidi = bar.celloArp[eighthIdx];
      const vel = eighthIdx === 0 ? 0.34 : eighthIdx === 2 || eighthIdx === 4 ? 0.27 : 0.23;
      this.playStringEnsemble(
        bus,
        this.humanizeTime(time, 0.004),
        midiToHz(arpMidi),
        BATTLE_STEP_SEC * 1.9,
        this.humanizeVel(vel, 0.06),
        'marcato'
      );
    }

    // 5. Karplus-Strong Antique Harpsichord Baroque Counter-Arpeggio (urgent 16th/8th drive)
    // Play on 16th steps with dynamic baroque waltz phrasing
    const hMidi = bar.harpsichordNotes[stepInBar];
    const hAccent = stepInBar === 0 ? 1.0 : stepInBar % 4 === 0 ? 0.85 : stepInBar % 2 === 0 ? 0.68 : 0.52;
    this.playPluckedString(
      bus,
      this.humanizeTime(time, 0.004),
      hMidi,
      'harpsichord',
      this.humanizeVel((isClimax ? 0.22 : 0.18) * hAccent, 0.06)
    );

    // 6. Dark Felt Piano Accent Octaves on Beat 1 & Beat 3
    if (stepInBar === 0 || stepInBar === 8) {
      const pVel = stepInBar === 0 ? 0.34 : 0.22;
      this.playFeltPianoNote(
        bus,
        this.humanizeTime(time, 0.005),
        midiToHz(bar.root),
        BATTLE_STEP_SEC * 6,
        pVel
      );
      this.playFeltPianoNote(
        bus,
        this.humanizeTime(time + 0.006, 0.005),
        midiToHz(bar.root + 12),
        BATTLE_STEP_SEC * 5,
        pVel * 0.85
      );
    }

    // 7. Ominous Bass Gothic Choir Chant on Beat 1
    if (stepInBar === 0) {
      const bassDur = BATTLE_STEP_SEC * 11.2;
      bar.bassChoir.forEach((midi, idx) => {
        this.playChoirVoice(
          bus,
          this.humanizeTime(time + idx * 0.014, 0.006),
          midiToHz(midi),
          bassDur,
          this.humanizeVel((isClimax ? 0.26 : 0.2) * (idx === 0 ? 1.0 : 0.84)),
          bar.choirVowel
        );
      });
    }

    // 8. Soaring Tragic Soprano Gothic Choir (+ Solo Cello doubling on dramatic climaxes!)
    const sopEv = this.battleSopranoMap.get(step);
    if (sopEv) {
      const dur = sopEv.len16 * BATTLE_STEP_SEC;
      const t = this.humanizeTime(time, 0.008);
      this.playChoirVoice(
        bus,
        t,
        midiToHz(sopEv.midi),
        dur,
        this.humanizeVel(sopEv.vel * 0.36),
        sopEv.vowel,
        sopEv.morphTo
      );
      if (sopEv.doubleCello) {
        this.playSoloCello(
          bus,
          this.humanizeTime(time + 0.006, 0.007),
          midiToHz(sopEv.midi - 12), // Singing rich octave below soprano!
          dur,
          this.humanizeVel(sopEv.vel * 0.34)
        );
      }
    }
  }

  // ============================================================================
  // 6 DEEPLY ORGANIC SYNTHESIZED ACOUSTIC INSTRUMENTS
  // ============================================================================

  /**
   * 1. Cathedral Pipe Organ:
   * Additive harmonic pipes (16' sub-octave + 8' fundamental + 4' octave + quiet 2⅔' fifth)
   * + bandpassed wind-chest chiff breath on attack + solemn swell into 4.8s cathedral reverb.
   */
  private playOrganChord(
    bus: { dry: AudioNode; wet: AudioNode },
    time: number,
    midis: number[],
    duration: number,
    velocity: number
  ): void {
    const perNoteVel = velocity / Math.sqrt(Math.max(1, midis.length));
    midis.forEach((midi, idx) => {
      this.playOrganNote(bus, time + idx * 0.009, midiToHz(midi), duration, perNoteVel);
    });
  }

  private playOrganNote(
    bus: { dry: AudioNode; wet: AudioNode },
    time: number,
    freq: number,
    duration: number,
    velocity: number
  ): void {
    const ctx = this.ctx;
    if (!ctx) return;

    const attack = clamp(duration * 0.14, 0.14, 0.32);
    const release = 0.72;
    const endTime = time + Math.max(duration, attack + 0.08) + release;

    // 4 pipe ranks: 16' (0.5x), 8' (1x), 4' (2x), 2⅔' (3x)
    const ranks: ReadonlyArray<readonly [number, OscillatorType, number, number]> = [
      [0.5, 'sine', 0.42, -1.5],
      [1.0, 'triangle', 0.46, 0],
      [2.0, 'sine', 0.17, 2.0],
      [3.0, 'sine', 0.06, -1.8],
    ];

    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = clamp(freq * 4.5, 650, 1750);
    lp.Q.value = 0.65;

    const env = ctx.createGain();
    const peak = velocity * 0.44;
    env.gain.setValueAtTime(0.0001, time);
    env.gain.linearRampToValueAtTime(peak, time + attack);
    env.gain.linearRampToValueAtTime(peak * 0.88, time + Math.max(duration, attack + 0.08));
    env.gain.exponentialRampToValueAtTime(0.0001, endTime);

    lp.connect(env);

    const drySend = ctx.createGain();
    drySend.gain.value = 0.54;
    const wetSend = ctx.createGain();
    wetSend.gain.value = 0.74;
    env.connect(drySend);
    env.connect(wetSend);
    drySend.connect(bus.dry);
    wetSend.connect(bus.wet);

    ranks.forEach(([mult, type, amp, detune]) => {
      const pipeFreq = freq * mult;
      if (pipeFreq < 24 || pipeFreq > 3800) return;
      const osc = ctx.createOscillator();
      osc.type = type;
      osc.frequency.setValueAtTime(pipeFreq, time);
      osc.detune.setValueAtTime(detune, time);

      const g = ctx.createGain();
      g.gain.value = amp;

      osc.connect(g);
      g.connect(lp);
      osc.start(time);
      osc.stop(endTime + 0.02);
    });

    // Subtle wind-chest chiff breath on pipe speech onset
    if (this.pinkNoiseBuffer) {
      const chiff = ctx.createBufferSource();
      chiff.buffer = this.pinkNoiseBuffer;
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.value = clamp(freq * 2.2, 320, 1400);
      bp.Q.value = 2.6;

      const cGain = ctx.createGain();
      cGain.gain.setValueAtTime(0.0001, time);
      cGain.gain.linearRampToValueAtTime(velocity * 0.048, time + 0.035);
      cGain.gain.exponentialRampToValueAtTime(0.0001, time + 0.11);

      chiff.connect(bp);
      bp.connect(cGain);
      cGain.connect(lp);
      chiff.start(time);
      chiff.stop(time + 0.13);
    }
  }

  /**
   * 2. Bowed Contrabass & Cello Section:
   * 4 detuned voices (-7, -2.5, +2.5, +7 cents) + filtered pink-noise bow-rosin attack (40-90ms)
   * + parallel wooden body formant filters (110 Hz air, 235 Hz wood, 520 Hz chest)
   * + natural lowpass cutoff envelope & delayed 4.8 Hz organic vibrato.
   */
  private playStringEnsemble(
    bus: { dry: AudioNode; wet: AudioNode },
    time: number,
    freq: number,
    duration: number,
    velocity: number,
    style: 'sustained' | 'marcato'
  ): void {
    const ctx = this.ctx;
    if (!ctx) return;

    const isMarcato = style === 'marcato';
    const attack = isMarcato ? 0.042 : 0.16;
    const release = isMarcato ? 0.16 : 0.52;
    const endTime = time + Math.max(duration, attack + 0.05) + release;

    // 4 detuned bowed voices per note for lush orchestral ensemble width
    const detunes = [-7, -2.5, 2.5, 7];
    const oscSum = ctx.createGain();
    oscSum.gain.value = 0.24;

    const oscs: OscillatorNode[] = [];
    for (let i = 0; i < detunes.length; i++) {
      const osc = ctx.createOscillator();
      osc.type = i === 1 || i === 2 ? 'sawtooth' : 'triangle';
      osc.frequency.setValueAtTime(freq, time);
      osc.detune.setValueAtTime(detunes[i], time);
      osc.connect(oscSum);
      oscs.push(osc);
    }

    // Extra soft sawtooth on outer voices for rich contrabass/cello harmonics
    const sawWarm = ctx.createOscillator();
    sawWarm.type = 'sawtooth';
    sawWarm.frequency.setValueAtTime(freq, time);
    sawWarm.detune.setValueAtTime(-5.2, time);
    const sawWarmG = ctx.createGain();
    sawWarmG.gain.value = 0.2;
    sawWarm.connect(sawWarmG);
    sawWarmG.connect(oscSum);
    oscs.push(sawWarm);

    // Natural bow expression lowpass envelope
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.Q.value = isMarcato ? 1.05 : 0.75;
    const startCut = clamp(freq * 1.9, 220, 700);
    const peakCut = clamp(freq * (isMarcato ? 4.2 : 3.8) * (0.75 + velocity * 0.5), 420, 1750);
    lp.frequency.setValueAtTime(startCut, time);
    lp.frequency.exponentialRampToValueAtTime(peakCut, time + attack + 0.06);
    lp.frequency.exponentialRampToValueAtTime(
      clamp(peakCut * 0.66, 280, 1250),
      Math.max(time + attack + 0.08, time + duration)
    );

    oscSum.connect(lp);

    // Filtered pink-noise bow-rosin scrape attack (40-90ms)
    if (this.pinkNoiseBuffer) {
      const rosin = ctx.createBufferSource();
      rosin.buffer = this.pinkNoiseBuffer;
      const rBp = ctx.createBiquadFilter();
      rBp.type = 'bandpass';
      rBp.frequency.value = isMarcato ? 1350 : 1050;
      rBp.Q.value = 2.0;

      const rDur = isMarcato ? 0.045 : 0.085;
      const rGain = ctx.createGain();
      rGain.gain.setValueAtTime(0.0001, time);
      rGain.gain.linearRampToValueAtTime(velocity * (isMarcato ? 0.075 : 0.042), time + 0.014);
      rGain.gain.exponentialRampToValueAtTime(0.0001, time + rDur);

      rosin.connect(rBp);
      rBp.connect(rGain);
      rGain.connect(lp);
      rosin.start(time);
      rosin.stop(time + rDur + 0.02);
    }

    // Parallel wooden body formant filters (110 Hz air, 235 Hz wood, 520 Hz chest)
    const fAir = ctx.createBiquadFilter();
    fAir.type = 'bandpass';
    fAir.frequency.value = 110;
    fAir.Q.value = 2.4;
    const gAir = ctx.createGain();
    gAir.gain.value = 0.44;

    const fWood = ctx.createBiquadFilter();
    fWood.type = 'bandpass';
    fWood.frequency.value = 235;
    fWood.Q.value = 2.5;
    const gWood = ctx.createGain();
    gWood.gain.value = 0.46;

    const fChest = ctx.createBiquadFilter();
    fChest.type = 'bandpass';
    fChest.frequency.value = 520;
    fChest.Q.value = 2.1;
    const gChest = ctx.createGain();
    gChest.gain.value = 0.32;

    const gDirect = ctx.createGain();
    gDirect.gain.value = 0.44;

    const env = ctx.createGain();
    const peakAmp = velocity * (isMarcato ? 0.62 : 0.56);
    env.gain.setValueAtTime(0.0001, time);
    env.gain.linearRampToValueAtTime(peakAmp, time + attack);
    if (isMarcato) {
      env.gain.exponentialRampToValueAtTime(Math.max(0.001, peakAmp * 0.36), time + duration);
      env.gain.exponentialRampToValueAtTime(0.0001, endTime);
    } else {
      const swellMid = time + attack + Math.max(0.08, (duration - attack) * 0.48);
      env.gain.linearRampToValueAtTime(peakAmp * 1.08, swellMid);
      env.gain.linearRampToValueAtTime(peakAmp * 0.82, time + Math.max(duration, attack + 0.1));
      env.gain.exponentialRampToValueAtTime(0.0001, endTime);
    }

    lp.connect(gDirect);
    lp.connect(fAir);
    fAir.connect(gAir);
    lp.connect(fWood);
    fWood.connect(gWood);
    lp.connect(fChest);
    fChest.connect(gChest);

    gDirect.connect(env);
    gAir.connect(env);
    gWood.connect(env);
    gChest.connect(env);

    const drySend = ctx.createGain();
    drySend.gain.value = isMarcato ? 0.8 : 0.56;
    const wetSend = ctx.createGain();
    wetSend.gain.value = isMarcato ? 0.38 : 0.68;

    env.connect(drySend);
    env.connect(wetSend);
    drySend.connect(bus.dry);
    wetSend.connect(bus.wet);

    // Delayed 4.8 Hz organic vibrato LFO on sustained notes
    if (!isMarcato && duration >= 0.55) {
      const vib = ctx.createOscillator();
      vib.type = 'sine';
      vib.frequency.setValueAtTime(4.8, time);

      const vDepth = ctx.createGain();
      vDepth.gain.setValueAtTime(0.001, time);
      vDepth.gain.linearRampToValueAtTime(0.001, time + 0.22);
      vDepth.gain.linearRampToValueAtTime(8.5, time + Math.min(duration * 0.65, 0.7));

      vib.connect(vDepth);
      for (const osc of oscs) {
        vDepth.connect(osc.detune);
      }
      vib.start(time);
      vib.stop(endTime + 0.02);
    }

    for (const osc of oscs) {
      osc.start(time);
      osc.stop(endTime + 0.02);
    }
  }

  /**
   * 3. Solo Tragic Cello:
   * Expressive melodic solo cello supporting true portamento pitch-slides (fromFreq -> freq over 90-160ms),
   * rich bow crescendo-decrescendo swell dynamics, warm rosin bow bite, and wood/chest formants.
   */
  private playSoloCello(
    bus: { dry: AudioNode; wet: AudioNode },
    time: number,
    freq: number,
    duration: number,
    velocity: number,
    fromFreq?: number
  ): void {
    const ctx = this.ctx;
    if (!ctx) return;

    const attack = clamp(duration * 0.16, 0.095, 0.21);
    const release = 0.42;
    const endTime = time + Math.max(duration, attack + 0.08) + release;
    const slideDur = 0.125; // Expressive 125ms mournful portamento

    const sawA = ctx.createOscillator();
    sawA.type = 'sawtooth';
    sawA.detune.setValueAtTime(3.2, time);

    const sawB = ctx.createOscillator();
    sawB.type = 'sawtooth';
    sawB.detune.setValueAtTime(-3.2, time);

    const triCore = ctx.createOscillator();
    triCore.type = 'triangle';

    const oscList = [sawA, sawB, triCore];
    for (const osc of oscList) {
      if (fromFreq && Math.abs(fromFreq - freq) > 0.5) {
        osc.frequency.setValueAtTime(fromFreq, time);
        osc.frequency.exponentialRampToValueAtTime(freq, time + Math.min(slideDur, duration * 0.45));
      } else {
        osc.frequency.setValueAtTime(freq, time);
      }
    }

    const sawG = ctx.createGain();
    sawG.gain.value = 0.38;
    const triG = ctx.createGain();
    triG.gain.value = 0.36;

    sawA.connect(sawG);
    sawB.connect(sawG);
    triCore.connect(triG);

    // Expressive bow lowpass opening into warm singing tone
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.Q.value = 0.9;
    const peakCut = clamp(freq * 4.8 * (0.75 + velocity * 0.45), 550, 2150);
    lp.frequency.setValueAtTime(clamp(freq * 2.0, 280, 750), time);
    lp.frequency.exponentialRampToValueAtTime(peakCut, time + attack + 0.12);
    lp.frequency.exponentialRampToValueAtTime(
      clamp(peakCut * 0.65, 380, 1400),
      Math.max(time + attack + 0.14, time + duration)
    );

    sawG.connect(lp);
    triG.connect(lp);

    // Warm bow rosin bite
    if (this.pinkNoiseBuffer) {
      const rosin = ctx.createBufferSource();
      rosin.buffer = this.pinkNoiseBuffer;
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.value = 1320;
      bp.Q.value = 2.2;

      const rGain = ctx.createGain();
      rGain.gain.setValueAtTime(0.0001, time);
      rGain.gain.linearRampToValueAtTime(velocity * 0.055, time + 0.015);
      rGain.gain.exponentialRampToValueAtTime(0.0001, time + 0.062);

      rosin.connect(bp);
      bp.connect(rGain);
      rGain.connect(lp);
      rosin.start(time);
      rosin.stop(time + 0.08);
    }

    // Parallel wooden body & singing cello formants (110 Hz, 235 Hz, 520 Hz)
    const fAir = ctx.createBiquadFilter();
    fAir.type = 'bandpass';
    fAir.frequency.value = 110;
    fAir.Q.value = 2.3;
    const gAir = ctx.createGain();
    gAir.gain.value = 0.34;

    const fWood = ctx.createBiquadFilter();
    fWood.type = 'bandpass';
    fWood.frequency.value = 235;
    fWood.Q.value = 2.6;
    const gWood = ctx.createGain();
    gWood.gain.value = 0.48;

    const fChest = ctx.createBiquadFilter();
    fChest.type = 'bandpass';
    fChest.frequency.value = 520;
    fChest.Q.value = 2.1;
    const gChest = ctx.createGain();
    gChest.gain.value = 0.42;

    const gDirect = ctx.createGain();
    gDirect.gain.value = 0.48;

    // Rich crescendo-decrescendo dynamic swell envelope
    const env = ctx.createGain();
    const peak = velocity * 0.56;
    const swellApex = time + attack + Math.max(0.08, (duration - attack) * 0.46);
    env.gain.setValueAtTime(0.0001, time);
    env.gain.linearRampToValueAtTime(peak * 0.82, time + attack);
    env.gain.linearRampToValueAtTime(peak * 1.14, swellApex);
    env.gain.linearRampToValueAtTime(peak * 0.72, time + Math.max(duration, attack + 0.1));
    env.gain.exponentialRampToValueAtTime(0.0001, endTime);

    lp.connect(gDirect);
    lp.connect(fAir);
    fAir.connect(gAir);
    lp.connect(fWood);
    fWood.connect(gWood);
    lp.connect(fChest);
    fChest.connect(gChest);

    gDirect.connect(env);
    gAir.connect(env);
    gWood.connect(env);
    gChest.connect(env);

    const drySend = ctx.createGain();
    drySend.gain.value = 0.66;
    const wetSend = ctx.createGain();
    wetSend.gain.value = 0.64;

    env.connect(drySend);
    env.connect(wetSend);
    drySend.connect(bus.dry);
    wetSend.connect(bus.wet);

    // Expressive delayed 4.8 Hz solo vibrato
    if (duration >= 0.42) {
      const vib = ctx.createOscillator();
      vib.type = 'sine';
      vib.frequency.setValueAtTime(4.85, time);

      const vDepth = ctx.createGain();
      vDepth.gain.setValueAtTime(0.001, time);
      vDepth.gain.linearRampToValueAtTime(0.001, time + 0.18);
      vDepth.gain.linearRampToValueAtTime(12.5, time + Math.min(duration * 0.6, 0.58));

      vib.connect(vDepth);
      vDepth.connect(sawA.detune);
      vDepth.connect(sawB.detune);
      vDepth.connect(triCore.detune);
      vib.start(time);
      vib.stop(endTime + 0.02);
    }

    for (const osc of oscList) {
      osc.start(time);
      osc.stop(endTime + 0.02);
    }
  }

  /**
   * 4. Dark Souls Gothic Choir ("Ah" / "Oo" / "Eh"):
   * Authentic parallel 3-formant vocal filter bank fed by detuned vocal-cord chorus + choral breath noise,
   * slow solemn swell envelope, and optional smooth vowel morphing!
   */
  private playChoirVoice(
    bus: { dry: AudioNode; wet: AudioNode },
    time: number,
    freq: number,
    duration: number,
    velocity: number,
    vowel: ChoirVowel,
    morphTo?: ChoirVowel
  ): void {
    const ctx = this.ctx;
    if (!ctx) return;

    const attack = clamp(duration * 0.24, 0.22, 0.52);
    const release = 0.85;
    const endTime = time + Math.max(duration, attack + 0.1) + release;
    const isSoprano = freq > 370;
    const formantShift = isSoprano ? 1.12 : 1.0;

    // Detuned vocal-cord chorus (3 sawtooth + 1 soft triangle)
    const cordSum = ctx.createGain();
    cordSum.gain.value = 0.26;

    const detunes = [-8.5, 0, 8.5];
    const oscs: OscillatorNode[] = [];
    for (const d of detunes) {
      const osc = ctx.createOscillator();
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(freq, time);
      osc.detune.setValueAtTime(d, time);
      osc.connect(cordSum);
      oscs.push(osc);
    }

    const coreTri = ctx.createOscillator();
    coreTri.type = 'triangle';
    coreTri.frequency.setValueAtTime(freq, time);
    const triG = ctx.createGain();
    triG.gain.value = 0.45;
    coreTri.connect(triG);
    triG.connect(cordSum);
    oscs.push(coreTri);

    // Subtle choral breath air noise
    if (this.pinkNoiseBuffer) {
      const breath = ctx.createBufferSource();
      breath.buffer = this.pinkNoiseBuffer;
      breath.loop = true;

      const bBp = ctx.createBiquadFilter();
      bBp.type = 'bandpass';
      bBp.frequency.value = isSoprano ? 1750 : 1200;
      bBp.Q.value = 1.4;

      const bGain = ctx.createGain();
      bGain.gain.value = 0.085;

      breath.connect(bBp);
      bBp.connect(bGain);
      bGain.connect(cordSum);
      breath.start(time);
      breath.stop(endTime + 0.02);
    }

    // Gentle pre-filter so vocal cords sound human and velvety
    const cordLp = ctx.createBiquadFilter();
    cordLp.type = 'lowpass';
    cordLp.frequency.value = isSoprano ? 3600 : 2850;
    cordSum.connect(cordLp);

    // Parallel 3-formant vocal filter bank with optional vowel morphing
    const env = ctx.createGain();
    const peak = velocity * (isSoprano ? 0.62 : 0.68);
    const swellMid = time + attack + Math.max(0.1, (duration - attack) * 0.5);
    env.gain.setValueAtTime(0.0001, time);
    env.gain.linearRampToValueAtTime(peak * 0.88, time + attack);
    env.gain.linearRampToValueAtTime(peak * 1.08, swellMid);
    env.gain.linearRampToValueAtTime(peak * 0.8, time + Math.max(duration, attack + 0.12));
    env.gain.exponentialRampToValueAtTime(0.0001, endTime);

    const startFormants = CHOIR_FORMANTS[vowel];
    const endFormants = morphTo ? CHOIR_FORMANTS[morphTo] : null;

    for (let i = 0; i < 3; i++) {
      const [f0, q0, g0] = startFormants[i];
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.setValueAtTime(f0 * formantShift, time);
      bp.Q.setValueAtTime(q0, time);

      const fg = ctx.createGain();
      fg.gain.setValueAtTime(g0, time);

      if (endFormants) {
        const [f1, , g1] = endFormants[i];
        bp.frequency.exponentialRampToValueAtTime(
          f1 * formantShift,
          time + Math.max(duration * 0.85, attack + 0.15)
        );
        fg.gain.linearRampToValueAtTime(g1, time + Math.max(duration * 0.85, attack + 0.15));
      }

      cordLp.connect(bp);
      bp.connect(fg);
      fg.connect(env);
    }

    // Lush cathedral reverb send so the choir floats in the stone nave
    const drySend = ctx.createGain();
    drySend.gain.value = 0.44;
    const wetSend = ctx.createGain();
    wetSend.gain.value = 0.82;

    env.connect(drySend);
    env.connect(wetSend);
    drySend.connect(bus.dry);
    wetSend.connect(bus.wet);

    // Subtle slow choir vibrato (4.6 Hz)
    const vib = ctx.createOscillator();
    vib.type = 'sine';
    vib.frequency.setValueAtTime(4.6, time);
    const vDepth = ctx.createGain();
    vDepth.gain.setValueAtTime(0.001, time);
    vDepth.gain.linearRampToValueAtTime(isSoprano ? 11 : 7, time + Math.min(duration * 0.55, 0.55));
    vib.connect(vDepth);
    for (const osc of oscs) {
      vDepth.connect(osc.detune);
    }
    vib.start(time);
    vib.stop(endTime + 0.02);

    for (const osc of oscs) {
      osc.start(time);
      osc.stop(endTime + 0.02);
    }
  }

  /**
   * 5A. Genuine Karplus-Strong Physical Plucked String Synthesis (Antique Harpsichord & Celtic Harp):
   * Fractional-delay damped comb waveguide buffer cached cleanly per (midi, timbre) —
   * haunting, woody, organic plucked strings with ZERO electronic plinks!
   */
  private getOrCreateKarplusStrongBuffer(midi: number, timbre: 'harp' | 'harpsichord'): AudioBuffer | null {
    const ctx = this.ctx;
    if (!ctx) return null;

    const key = `${timbre}:${midi}`;
    const cached = this.ksBufferCache.get(key);
    if (cached) return cached;

    const rate = ctx.sampleRate;
    const freq = midiToHz(midi);
    const isHarp = timbre === 'harp';
    const durSec = isHarp ? 2.15 : 1.05;
    const totalSamples = Math.floor(rate * durSec);
    const buffer = ctx.createBuffer(1, totalSamples, rate);
    const out = buffer.getChannelData(0);

    // Fractional delay line length for exact concert intonation across all octaves
    const periodFloat = clamp(rate / freq, 8, rate / 32);
    const periodInt = Math.floor(periodFloat);
    const frac = periodFloat - periodInt;

    // Excitation burst: filtered noise shaped by realistic pluck-position comb
    const pluckDelay = Math.max(1, Math.round(periodInt * (isHarp ? 0.36 : 0.16)));
    const initNoise = new Float32Array(periodInt + 2);
    let lpEx = 0;
    const exAlpha = isHarp ? 0.32 : 0.62;
    for (let i = 0; i < initNoise.length; i++) {
      const raw = Math.random() * 2 - 1;
      lpEx += exAlpha * (raw - lpEx);
      initNoise[i] = lpEx;
    }

    // Apply pluck-position comb & remove DC offset
    let mean = 0;
    for (let i = 0; i < periodInt + 2; i++) {
      const comb = i >= pluckDelay ? initNoise[i] - initNoise[i - pluckDelay] * 0.65 : initNoise[i];
      out[i] = comb;
      mean += comb;
    }
    mean /= periodInt + 2;
    for (let i = 0; i < periodInt + 2; i++) {
      out[i] -= mean;
    }

    // Karplus-Strong damped averaging waveguide loop
    const pitchDamp = clamp(1 - (freq / 3200) * 0.0025, 0.991, 0.9982);
    const decay = (isHarp ? 0.9972 : 0.9942) * pitchDamp;
    const blend = isHarp ? 0.48 : 0.68; // Lower blend = darker warm gut harp; higher = crisper antique clavecin

    let prevSample = 0;
    for (let i = periodInt + 2; i < totalSamples; i++) {
      const idxA = i - periodInt;
      const idxB = idxA - 1;
      // Fractional linear interpolation for dead-on pitch
      const delayed = out[idxA] * (1 - frac) + out[idxB] * frac;
      // Classic Karplus-Strong two-point averaging damping filter
      const filtered = blend * delayed + (1 - blend) * prevSample;
      prevSample = delayed;
      out[i] = filtered * decay;
    }

    // Gentle 1.8ms attack ramp & 45ms tail fade-out + normalize peak
    const attackSamples = Math.floor(rate * 0.0018);
    const fadeOutSamples = Math.floor(rate * 0.045);
    let peak = 0.001;
    for (let i = 0; i < totalSamples; i++) {
      if (i < attackSamples) out[i] *= i / attackSamples;
      if (i > totalSamples - fadeOutSamples) {
        out[i] *= (totalSamples - i) / fadeOutSamples;
      }
      const a = Math.abs(out[i]);
      if (a > peak) peak = a;
    }
    const norm = 0.82 / peak;
    for (let i = 0; i < totalSamples; i++) {
      out[i] *= norm;
    }

    // Keep cache lean
    if (this.ksBufferCache.size >= 96) {
      const firstKey = this.ksBufferCache.keys().next().value;
      if (firstKey !== undefined) this.ksBufferCache.delete(firstKey);
    }
    this.ksBufferCache.set(key, buffer);
    return buffer;
  }

  private playPluckedString(
    bus: { dry: AudioNode; wet: AudioNode },
    time: number,
    midi: number,
    timbre: 'harp' | 'harpsichord',
    velocity: number
  ): void {
    const ctx = this.ctx;
    if (!ctx) return;

    const ksBuf = this.getOrCreateKarplusStrongBuffer(midi, timbre);
    if (!ksBuf) return;

    const src = ctx.createBufferSource();
    src.buffer = ksBuf;
    src.detune.setValueAtTime((Math.random() * 2 - 1) * 2.5, time);

    // Wooden soundboard resonance shaping
    const bodyBump = ctx.createBiquadFilter();
    bodyBump.type = 'peaking';
    bodyBump.frequency.value = timbre === 'harp' ? 260 : 340;
    bodyBump.Q.value = 1.3;
    bodyBump.gain.value = 3.2;

    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = timbre === 'harp' ? 3100 : 4100;
    lp.Q.value = 0.7;

    const gain = ctx.createGain();
    gain.gain.value = velocity * (timbre === 'harp' ? 0.68 : 0.56);

    const drySend = ctx.createGain();
    drySend.gain.value = timbre === 'harp' ? 0.58 : 0.76;
    const wetSend = ctx.createGain();
    wetSend.gain.value = timbre === 'harp' ? 0.68 : 0.44;

    src.connect(bodyBump);
    bodyBump.connect(lp);
    lp.connect(gain);
    gain.connect(drySend);
    gain.connect(wetSend);
    drySend.connect(bus.dry);
    wetSend.connect(bus.wet);

    src.start(time);
  }

  /**
   * 5B. Dark Felt Piano:
   * Warm damped fundamental + muted harmonics + soft wool-hammer thump + long melancholic damper tail.
   */
  private playFeltPianoNote(
    bus: { dry: AudioNode; wet: AudioNode },
    time: number,
    freq: number,
    duration: number,
    velocity: number
  ): void {
    const ctx = this.ctx;
    if (!ctx) return;

    const pitchScale = clamp(240 / Math.max(freq, 55), 0.55, 1.5);
    const tailDur = clamp(duration * 0.9 * pitchScale, 0.75, 3.2);
    const endTime = time + tailDur + 0.1;

    const osc1 = ctx.createOscillator();
    osc1.type = 'sine';
    osc1.frequency.setValueAtTime(freq, time);

    const osc2 = ctx.createOscillator();
    osc2.type = 'sine';
    osc2.frequency.setValueAtTime(freq * 2, time);
    osc2.detune.setValueAtTime(1.4, time);

    const osc3 = ctx.createOscillator();
    osc3.type = 'sine';
    osc3.frequency.setValueAtTime(freq * 3, time);
    osc3.detune.setValueAtTime(3.0, time);

    const g1 = ctx.createGain();
    g1.gain.value = 0.72;

    const g2 = ctx.createGain();
    g2.gain.setValueAtTime(0.24, time);
    g2.gain.exponentialRampToValueAtTime(0.03, time + tailDur * 0.65);

    const g3 = ctx.createGain();
    g3.gain.setValueAtTime(0.075, time);
    g3.gain.exponentialRampToValueAtTime(0.008, time + tailDur * 0.4);

    osc1.connect(g1);
    osc2.connect(g2);
    osc3.connect(g3);

    // Dark felt hammer lowpass sweep
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.Q.value = 0.6;
    const strikeCut = clamp(freq * (3.6 + velocity * 3.4), 520, 2100);
    const feltCut = clamp(freq * 1.85, 280, 960);
    lp.frequency.setValueAtTime(strikeCut, time);
    lp.frequency.exponentialRampToValueAtTime(feltCut, time + 0.17);

    g1.connect(lp);
    g2.connect(lp);
    g3.connect(lp);

    // Soft wool-hammer thump transient
    if (this.pinkNoiseBuffer) {
      const felt = ctx.createBufferSource();
      felt.buffer = this.pinkNoiseBuffer;
      const flp = ctx.createBiquadFilter();
      flp.type = 'lowpass';
      flp.frequency.value = 440;

      const fg = ctx.createGain();
      fg.gain.setValueAtTime(0.0001, time);
      fg.gain.linearRampToValueAtTime(velocity * 0.14, time + 0.006);
      fg.gain.exponentialRampToValueAtTime(0.0001, time + 0.032);

      felt.connect(flp);
      flp.connect(fg);
      fg.connect(lp);
      felt.start(time);
      felt.stop(time + 0.04);
    }

    // Melancholic two-stage damper-pedal envelope
    const env = ctx.createGain();
    const peak = velocity * 0.54;
    env.gain.setValueAtTime(0.0001, time);
    env.gain.linearRampToValueAtTime(peak, time + 0.011);
    env.gain.exponentialRampToValueAtTime(peak * 0.44, time + Math.min(0.32, tailDur * 0.3));
    env.gain.exponentialRampToValueAtTime(0.0001, endTime);

    lp.connect(env);

    const drySend = ctx.createGain();
    drySend.gain.value = 0.56;
    const wetSend = ctx.createGain();
    wetSend.gain.value = 0.68;

    env.connect(drySend);
    env.connect(wetSend);
    drySend.connect(bus.dry);
    wetSend.connect(bus.wet);

    osc1.start(time);
    osc2.start(time);
    osc3.start(time);
    osc1.stop(endTime + 0.02);
    osc2.stop(endTime + 0.02);
    osc3.stop(endTime + 0.02);
  }

  /**
   * 6A. Orchestral Timpani & Deep War-Drums:
   * Resonant pitch-dropping drum membrane (1.38x -> 1.0x over 85ms) + circular (1,1) mode + felt mallet thud.
   */
  private playTimpani(
    bus: { dry: AudioNode; wet: AudioNode },
    time: number,
    freq: number,
    velocity: number
  ): void {
    const ctx = this.ctx;
    if (!ctx) return;

    const decay = 1.15;
    const endTime = time + decay + 0.05;

    // Primary resonant kettledrum membrane with 1.38x -> 1.0x tension pitch-drop
    const membrane = ctx.createOscillator();
    membrane.type = 'sine';
    membrane.frequency.setValueAtTime(freq * 1.38, time);
    membrane.frequency.exponentialRampToValueAtTime(freq, time + 0.085);

    const memGain = ctx.createGain();
    memGain.gain.setValueAtTime(0.0001, time);
    memGain.gain.linearRampToValueAtTime(velocity * 0.68, time + 0.009);
    memGain.gain.exponentialRampToValueAtTime(velocity * 0.24, time + 0.26);
    memGain.gain.exponentialRampToValueAtTime(0.0001, endTime);

    // Drumhead secondary circular overtone (1.59x)
    const mode2 = ctx.createOscillator();
    mode2.type = 'triangle';
    mode2.frequency.setValueAtTime(freq * 1.59 * 1.24, time);
    mode2.frequency.exponentialRampToValueAtTime(freq * 1.59, time + 0.075);

    const m2Gain = ctx.createGain();
    m2Gain.gain.setValueAtTime(0.0001, time);
    m2Gain.gain.linearRampToValueAtTime(velocity * 0.16, time + 0.007);
    m2Gain.gain.exponentialRampToValueAtTime(0.0001, time + 0.34);

    // Deep sub-kettle body rumble
    const kettleLp = ctx.createBiquadFilter();
    kettleLp.type = 'lowpass';
    kettleLp.frequency.value = 340;

    membrane.connect(memGain);
    mode2.connect(m2Gain);
    memGain.connect(kettleLp);
    m2Gain.connect(kettleLp);

    // Felt-mallet impact thud
    if (this.pinkNoiseBuffer) {
      const mallet = ctx.createBufferSource();
      mallet.buffer = this.pinkNoiseBuffer;
      const mLp = ctx.createBiquadFilter();
      mLp.type = 'lowpass';
      mLp.frequency.value = 360;

      const mGain = ctx.createGain();
      mGain.gain.setValueAtTime(0.0001, time);
      mGain.gain.linearRampToValueAtTime(velocity * 0.52, time + 0.006);
      mGain.gain.exponentialRampToValueAtTime(0.0001, time + 0.065);

      mallet.connect(mLp);
      mLp.connect(mGain);
      mGain.connect(kettleLp);
      mallet.start(time);
      mallet.stop(time + 0.08);
    }

    const drySend = ctx.createGain();
    drySend.gain.value = 0.85;
    const wetSend = ctx.createGain();
    wetSend.gain.value = 0.56;

    kettleLp.connect(drySend);
    kettleLp.connect(wetSend);
    drySend.connect(bus.dry);
    wetSend.connect(bus.wet);

    membrane.start(time);
    mode2.start(time);
    membrane.stop(endTime + 0.02);
    mode2.stop(endTime + 0.02);
  }

  /**
   * 6B. Submerged Bronze Abbey Bell ("Le Glas d'Ys"):
   * Authentic inharmonic bronze partial ratios (0.5, 1.0, 1.183, 1.506, 2.0, 2.514, 3.011)
   * with slow twin-partial beating decay echoing across the fog.
   */
  private playAbbeyBell(
    bus: { dry: AudioNode; wet: AudioNode },
    time: number,
    baseFreq: number,
    velocity: number
  ): void {
    const ctx = this.ctx;
    if (!ctx) return;

    const bellOut = ctx.createGain();
    bellOut.gain.value = velocity * 0.52;

    const warmLp = ctx.createBiquadFilter();
    warmLp.type = 'lowpass';
    warmLp.frequency.value = 2600;

    const drySend = ctx.createGain();
    drySend.gain.value = 0.38;
    const wetSend = ctx.createGain();
    wetSend.gain.value = 0.92;

    bellOut.connect(warmLp);
    warmLp.connect(drySend);
    warmLp.connect(wetSend);
    drySend.connect(bus.dry);
    wetSend.connect(bus.wet);

    ABBEY_BELL_PARTIALS.forEach(([ratio, relAmp, decaySec], idx) => {
      const f = baseFreq * ratio;
      if (f > 4400) return;

      const osc = ctx.createOscillator();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(f, time);

      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, time);
      g.gain.linearRampToValueAtTime(relAmp, time + 0.014);
      g.gain.exponentialRampToValueAtTime(0.0001, time + decaySec);

      osc.connect(g);
      g.connect(bellOut);
      osc.start(time);
      osc.stop(time + decaySec + 0.04);

      // Slow bronze beating on prime & minor-third tierce partials
      if (idx === 1 || idx === 2) {
        const twin = ctx.createOscillator();
        twin.type = 'sine';
        twin.frequency.setValueAtTime(f + (idx === 1 ? 0.65 : 1.1), time);

        const tg = ctx.createGain();
        tg.gain.setValueAtTime(0.0001, time);
        tg.gain.linearRampToValueAtTime(relAmp * 0.65, time + 0.018);
        tg.gain.exponentialRampToValueAtTime(0.0001, time + decaySec * 0.92);

        twin.connect(tg);
        tg.connect(bellOut);
        twin.start(time);
        twin.stop(time + decaySec + 0.04);
      }
    });

    // Soft bronze clapper impact
    if (this.pinkNoiseBuffer) {
      const strike = ctx.createBufferSource();
      strike.buffer = this.pinkNoiseBuffer;
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.value = 880;
      bp.Q.value = 2.4;

      const sg = ctx.createGain();
      sg.gain.setValueAtTime(0.0001, time);
      sg.gain.linearRampToValueAtTime(0.32, time + 0.005);
      sg.gain.exponentialRampToValueAtTime(0.0001, time + 0.065);

      strike.connect(bp);
      bp.connect(sg);
      sg.connect(bellOut);
      strike.start(time);
      strike.stop(time + 0.08);
    }
  }

  // ============================================================================
  // INTERACTIVE COMBAT MUSICAL STINGERS (Backwards-Compatible Public API)
  // ============================================================================

  private ensureStingerReady(): { ctx: AudioContext; bus: { dry: AudioNode; wet: AudioNode } } | null {
    if (!this.initialized) this.init();
    if (!this.ctx || !this.stingerDry || !this.stingerWet) return null;
    if (this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    return { ctx: this.ctx, bus: { dry: this.stingerDry, wet: this.stingerWet } };
  }

  /**
   * Colossal Soulsborne orchestral organ + string ensemble + gothic choir chord hit + bronze abbey bell
   * when landing a Perfect Parry Counter-Attack!
   */
  public playCounterSwell(): void {
    const ready = this.ensureStingerReady();
    if (!ready) return;
    const { ctx, bus } = ready;
    const now = ctx.currentTime;

    // 1. Thunderous Timpani + Cathedral Pipe Organ D-minor/A-major power chord
    this.playTimpani(bus, now, midiToHz(38), 0.85);
    this.playOrganChord(bus, now, [38, 45, 50, 57, 62], 1.75, 0.56);

    // 2. Massive Gothic Choir dramatic chord burst ("Ah")
    [50, 57, 65, 74].forEach((midi, idx) => {
      this.playChoirVoice(bus, now + idx * 0.014, midiToHz(midi), 1.35, 0.36, 'Ah');
    });

    // 3. Bowed String Ensemble surge
    [50, 57, 62].forEach((midi, idx) => {
      this.playStringEnsemble(bus, now + idx * 0.018, midiToHz(midi), 1.25, 0.42, 'sustained');
    });

    // 4. Resonant Bronze Abbey Bell chime ("Le Glas d'Ys") + sweeping Karplus-Strong harp flourish
    this.playAbbeyBell(bus, now + 0.015, midiToHz(50), 0.42);
    [62, 65, 69, 73, 74, 81].forEach((midi, idx) => {
      this.playPluckedString(bus, now + idx * 0.032, midi, 'harpsichord', 0.3 + idx * 0.02);
    });
  }

  /**
   * Chilling crystalline spectral harp/bell harmonic with an eerie reverse-swell feel —
   * unmistakable by ear for Expedition 33 / Soulsborne parrying!
   */
  public playTelegraphPing(beatIndex: number): void {
    const ready = this.ensureStingerReady();
    if (!ready) return;
    const { ctx, bus } = ready;
    const now = ctx.currentTime;

    // Musically ascending across multi-beat enemy combos (A5 -> D6 -> E6 -> F6)
    const pingMidis = [81, 86, 88, 89];
    const midi = pingMidis[Math.abs(beatIndex) % pingMidis.length];
    const freq = midiToHz(midi);

    // 1. Eerie 105ms reverse-swell spectral breath leading into the ping
    const swellOsc = ctx.createOscillator();
    swellOsc.type = 'sine';
    swellOsc.frequency.setValueAtTime(freq * 0.495, now);
    swellOsc.frequency.exponentialRampToValueAtTime(freq * 0.5, now + 0.105);

    const swellGain = ctx.createGain();
    swellGain.gain.setValueAtTime(0.0001, now);
    swellGain.gain.exponentialRampToValueAtTime(0.22, now + 0.105);
    swellGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.24);

    swellOsc.connect(swellGain);
    swellGain.connect(bus.dry);
    swellGain.connect(bus.wet);
    swellOsc.start(now);
    swellOsc.stop(now + 0.26);

    // 2. Razor-crisp crystalline bronze-harp harmonic chime right at peak
    const hitTime = now + 0.085;
    const partials: ReadonlyArray<readonly [number, number, number]> = [
      [1.0, 0.34, 0.48],
      [1.506, 0.14, 0.3],
      [2.0, 0.15, 0.28],
      [2.514, 0.06, 0.18],
    ];

    partials.forEach(([ratio, peak, decay]) => {
      const osc = ctx.createOscillator();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq * ratio, hitTime);

      const gain = ctx.createGain();
      gain.gain.setValueAtTime(0.0001, hitTime);
      gain.gain.linearRampToValueAtTime(peak, hitTime + 0.004);
      gain.gain.exponentialRampToValueAtTime(0.0001, hitTime + decay);

      osc.connect(gain);
      gain.connect(bus.dry);
      gain.connect(bus.wet);
      osc.start(hitTime);
      osc.stop(hitTime + decay + 0.03);
    });

    // Karplus-Strong spectral harp pluck underneath for organic acoustic snap
    this.playPluckedString(bus, hitTime, midi - 12, 'harp', 0.34);
  }

  /**
   * Resonant golden harmonic chime (perfect) vs muted deep felt/timpani thud (missed) on Attack QTE.
   */
  public playQteTimingHit(perfect: boolean): void {
    const ready = this.ensureStingerReady();
    if (!ready) return;
    const { ctx, bus } = ready;
    const now = ctx.currentTime;

    if (perfect) {
      // Golden Picardy-third harp + bell harmonic shimmer (D5, A5, F#6)
      this.playPluckedString(bus, now, 74, 'harp', 0.44);
      this.playPluckedString(bus, now + 0.025, 81, 'harp', 0.4);
      this.playAbbeyBell(bus, now, midiToHz(62), 0.22);

      [74, 81, 90].forEach((midi, idx) => {
        const t = now + idx * 0.02;
        const osc = ctx.createOscillator();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(midiToHz(midi), t);

        const g = ctx.createGain();
        g.gain.setValueAtTime(0.0001, t);
        g.gain.linearRampToValueAtTime(idx === 0 ? 0.24 : 0.15, t + 0.006);
        g.gain.exponentialRampToValueAtTime(0.0001, t + 0.65);

        osc.connect(g);
        g.connect(bus.dry);
        g.connect(bus.wet);
        osc.start(t);
        osc.stop(t + 0.7);
      });
    } else {
      // Deep muted felt-mallet thud
      this.playTimpani(bus, now, midiToHz(38), 0.32);
    }
  }
}

export const musicEngine = new MusicEngine();
