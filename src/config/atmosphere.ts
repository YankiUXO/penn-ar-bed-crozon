import type { ZoneId } from './worldContract';

export type WeatherId = 'eclaircie' | 'brume' | 'crachin' | 'grain';
export type DayPhaseId = 'aube' | 'jour' | 'apres_midi' | 'crepuscule' | 'nuit';

export interface AtmosphereSample {
  phase: DayPhaseId;
  nightFactor: number;
  windowGlow: number;
  fogColorHex: string;
  fogDensity: number;
  hemiSkyHex: string;
  hemiGroundHex: string;
  hemiIntensity: number;
  dirColorHex: string;
  dirIntensity: number;
  dirPositionOffset: [number, number, number];
  seaDeepHex: string;
  seaMidHex: string;
  seaCrestHex: string;
  seaFoamHex: string;
  waveScale: number;
  rainIntensity: number;
  windStrength: number;
  exposure: number;
  plateTintRgb: [number, number, number];
  seagullActivity: number;
}

export interface PhasePreset {
  nightFactor: number;
  windowGlow: number;
  fogColorHex: string;
  fogDensity: number;
  hemiSkyHex: string;
  hemiGroundHex: string;
  hemiIntensity: number;
  dirColorHex: string;
  dirIntensity: number;
  seaDeepHex: string;
  seaMidHex: string;
  seaCrestHex: string;
  seaFoamHex: string;
  exposure: number;
  plateTintRgb: [number, number, number];
  seagullActivity: number;
}

export interface WeatherPreset {
  rainIntensity: number;
  windStrength: number;
  fogDensityDelta: number;
  fogTintHex: string;
  fogTintMix: number;
  exposureDelta: number;
  dirIntensityMult: number;
  hemiIntensityMult: number;
  waveScale: number;
  seagullMult: number;
  plateTintMult: [number, number, number];
  windowGlowAdd: number;
}

/** 10 real minutes = 24 in-game hours */
export const DAY_CYCLE_REAL_SECONDS = 600;

/** 09h30 — bright pearl-grey Breton morning */
export const DEFAULT_START_HOUR = 9.5;

export const WEATHER_IDS: ReadonlyArray<WeatherId> = [
  'eclaircie',
  'brume',
  'crachin',
  'grain',
];

export const PHASE_LABELS_FR: Record<DayPhaseId, string> = {
  aube: 'Aube',
  jour: 'Jour',
  apres_midi: 'Après-midi',
  crepuscule: 'Crépuscule',
  nuit: 'Nuit',
};

export const WEATHER_LABELS_FR: Record<WeatherId, string> = {
  eclaircie: 'Éclaircie',
  brume: 'Brume',
  crachin: 'Crachin',
  grain: 'Grain',
};

export const PHASE_PRESETS: Record<DayPhaseId, PhasePreset> = {
  aube: {
    nightFactor: 0.28,
    windowGlow: 0.44,
    fogColorHex: '#8d99a6',
    fogDensity: 0.0056,
    hemiSkyHex: '#a7b4c4',
    hemiGroundHex: '#524b4e',
    hemiIntensity: 0.80,
    dirColorHex: '#efc4a4',
    dirIntensity: 1.08,
    seaDeepHex: '#1b3446',
    seaMidHex: '#315266',
    seaCrestHex: '#7d92a2',
    seaFoamHex: '#e2d6ce',
    exposure: 1.12,
    plateTintRgb: [1.02, 0.97, 0.95],
    seagullActivity: 0.72,
  },
  jour: {
    nightFactor: 0.0,
    windowGlow: 0.06,
    fogColorHex: '#92a7b2',
    fogDensity: 0.0040,
    hemiSkyHex: '#bdd0da',
    hemiGroundHex: '#58645c',
    hemiIntensity: 1.08,
    dirColorHex: '#eef3f6',
    dirIntensity: 1.62,
    seaDeepHex: '#193d4d',
    seaMidHex: '#2f6675',
    seaCrestHex: '#70a1ac',
    seaFoamHex: '#dfe9ec',
    exposure: 1.22,
    plateTintRgb: [1.0, 1.0, 1.0],
    seagullActivity: 1.0,
  },
  apres_midi: {
    nightFactor: 0.12,
    windowGlow: 0.22,
    fogColorHex: '#8a949d',
    fogDensity: 0.0046,
    hemiSkyHex: '#a9b6c2',
    hemiGroundHex: '#565045',
    hemiIntensity: 0.94,
    dirColorHex: '#e2c09a',
    dirIntensity: 1.40,
    seaDeepHex: '#163344',
    seaMidHex: '#295569',
    seaCrestHex: '#6f8f9c',
    seaFoamHex: '#dbd6ce',
    exposure: 1.16,
    plateTintRgb: [1.03, 0.99, 0.93],
    seagullActivity: 0.86,
  },
  crepuscule: {
    nightFactor: 0.62,
    windowGlow: 0.84,
    fogColorHex: '#3e4d62',
    fogDensity: 0.0062,
    hemiSkyHex: '#546682',
    hemiGroundHex: '#322b29',
    hemiIntensity: 0.60,
    dirColorHex: '#d99164',
    dirIntensity: 0.78,
    seaDeepHex: '#0e2234',
    seaMidHex: '#1c3a4f',
    seaCrestHex: '#4f6478',
    seaFoamHex: '#bcae9f',
    exposure: 1.07,
    plateTintRgb: [0.91, 0.85, 0.88],
    seagullActivity: 0.28,
  },
  nuit: {
    nightFactor: 1.0,
    windowGlow: 1.0,
    fogColorHex: '#1c2a3a',
    fogDensity: 0.0072,
    hemiSkyHex: '#344962',
    hemiGroundHex: '#1b222a',
    hemiIntensity: 0.40,
    dirColorHex: '#8da9c9',
    dirIntensity: 0.44,
    seaDeepHex: '#091622',
    seaMidHex: '#122638',
    seaCrestHex: '#2e475d',
    seaFoamHex: '#6f869a',
    exposure: 1.0,
    plateTintRgb: [0.66, 0.74, 0.88],
    seagullActivity: 0.04,
  },
};

export const WEATHER_PRESETS: Record<WeatherId, WeatherPreset> = {
  eclaircie: {
    rainIntensity: 0.0,
    windStrength: 0.25,
    fogDensityDelta: -0.0014,
    fogTintHex: '#a8bcc6',
    fogTintMix: 0.30,
    exposureDelta: 0.08,
    dirIntensityMult: 1.08,
    hemiIntensityMult: 1.07,
    waveScale: 0.90,
    seagullMult: 1.15,
    plateTintMult: [1.05, 1.05, 1.03],
    windowGlowAdd: 0.0,
  },
  brume: {
    rainIntensity: 0.05,
    windStrength: 0.18,
    fogDensityDelta: 0.0072,
    fogTintHex: '#8f9da6',
    fogTintMix: 0.46,
    exposureDelta: -0.02,
    dirIntensityMult: 0.86,
    hemiIntensityMult: 0.97,
    waveScale: 0.78,
    seagullMult: 0.65,
    plateTintMult: [0.95, 0.97, 0.99],
    windowGlowAdd: 0.14,
  },
  crachin: {
    rainIntensity: 0.48,
    windStrength: 0.50,
    fogDensityDelta: 0.0009,
    fogTintHex: '#7d919d',
    fogTintMix: 0.22,
    exposureDelta: -0.01,
    dirIntensityMult: 0.95,
    hemiIntensityMult: 0.96,
    waveScale: 1.05,
    seagullMult: 0.85,
    plateTintMult: [0.96, 0.98, 1.01],
    windowGlowAdd: 0.09,
  },
  grain: {
    rainIntensity: 1.0,
    windStrength: 1.0,
    fogDensityDelta: 0.0036,
    fogTintHex: '#3f505d',
    fogTintMix: 0.44,
    exposureDelta: -0.10,
    dirIntensityMult: 0.72,
    hemiIntensityMult: 0.82,
    waveScale: 1.48,
    seagullMult: 0.12,
    plateTintMult: [0.80, 0.86, 0.92],
    windowGlowAdd: 0.34,
  },
};

export function isWeatherId(value: unknown): value is WeatherId {
  return (
    value === 'eclaircie' ||
    value === 'brume' ||
    value === 'crachin' ||
    value === 'grain'
  );
}

export function normalizeHours(hours: number): number {
  if (!Number.isFinite(hours)) return DEFAULT_START_HOUR;
  const wrapped = hours % 24;
  return wrapped < 0 ? wrapped + 24 : wrapped;
}

export function getDayPhase(hours: number): DayPhaseId {
  const h = normalizeHours(hours);
  if (h >= 5.5 && h < 8.0) return 'aube';
  if (h >= 8.0 && h < 16.0) return 'jour';
  if (h >= 16.0 && h < 18.5) return 'apres_midi';
  if (h >= 18.5 && h < 20.75) return 'crepuscule';
  return 'nuit';
}

export function formatWorldClock(hours: number): string {
  const h = normalizeHours(hours);
  const totalMinutes = Math.floor(h * 60 + 1e-6) % 1440;
  const hh = Math.floor(totalMinutes / 60);
  const mm = totalMinutes % 60;
  return `${hh < 10 ? '0' : ''}${hh}h${mm < 10 ? '0' : ''}${mm}`;
}

export function pickNextWeather(
  zoneId: ZoneId,
  veilPressure: number,
  current: WeatherId,
  rng: () => number = Math.random
): WeatherId {
  const veil = Math.max(0, Math.min(1, veilPressure / 100));
  const isExposedHeadland = zoneId === 'pen_hir' || zoneId === 'roch_ruz';

  // Breton overcast climate: clearing is pearl-grey, never tropical sun
  let wEclaircie = isExposedHeadland ? 0.14 : 0.28;
  let wBrume = isExposedHeadland ? 0.28 : 0.24;
  let wCrachin = isExposedHeadland ? 0.34 : 0.34;
  let wGrain = isExposedHeadland ? 0.24 : 0.14;

  // High Veil pressure drives weather toward crachin & storm squalls
  wEclaircie *= Math.max(0.18, 1.0 - veil * 0.78);
  wBrume *= Math.max(0.55, 1.0 - veil * 0.30);
  wCrachin += veil * 0.22;
  wGrain += veil * 0.42;

  // Slightly discourage immediately repeating the exact same weather
  if (current === 'eclaircie') wEclaircie *= 0.28;
  else if (current === 'brume') wBrume *= 0.30;
  else if (current === 'crachin') wCrachin *= 0.38;
  else if (current === 'grain') wGrain *= 0.32;

  const total = wEclaircie + wBrume + wCrachin + wGrain;
  let roll = Math.max(0, Math.min(0.999999, rng())) * total;

  if ((roll -= wEclaircie) < 0) return 'eclaircie';
  if ((roll -= wBrume) < 0) return 'brume';
  if ((roll -= wCrachin) < 0) return 'crachin';
  return 'grain';
}

// ============================================================================
// Allocation-light color helpers (pure numeric hex interpolation)
// ============================================================================

const HEX_DIGITS = '0123456789abcdef';

function parseHexInt(hex: string): number {
  const s = hex.charCodeAt(0) === 35 ? hex.slice(1) : hex;
  return parseInt(s, 16) || 0;
}

function intToHex(rgb: number): string {
  const r = (rgb >> 16) & 255;
  const g = (rgb >> 8) & 255;
  const b = rgb & 255;
  return (
    '#' +
    HEX_DIGITS[(r >> 4) & 15] +
    HEX_DIGITS[r & 15] +
    HEX_DIGITS[(g >> 4) & 15] +
    HEX_DIGITS[g & 15] +
    HEX_DIGITS[(b >> 4) & 15] +
    HEX_DIGITS[b & 15]
  );
}

function lerpHexInt(a: number, b: number, t: number): number {
  const ar = (a >> 16) & 255;
  const ag = (a >> 8) & 255;
  const ab = a & 255;
  const br = (b >> 16) & 255;
  const bg = (b >> 8) & 255;
  const bb = b & 255;
  const r = Math.max(0, Math.min(255, Math.round(ar + (br - ar) * t)));
  const g = Math.max(0, Math.min(255, Math.round(ag + (bg - ag) * t)));
  const bl = Math.max(0, Math.min(255, Math.round(ab + (bb - ab) * t)));
  return (r << 16) | (g << 8) | bl;
}

function lerpNum(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function smoothstep01(t: number): number {
  const c = t < 0 ? 0 : t > 1 ? 1 : t;
  return c * c * (3 - 2 * c);
}

interface PhaseKeyframe {
  hour: number;
  phase: DayPhaseId;
}

const PHASE_KEYFRAMES: ReadonlyArray<PhaseKeyframe> = [
  { hour: 0.0, phase: 'nuit' },
  { hour: 4.75, phase: 'nuit' },
  { hour: 6.6, phase: 'aube' },
  { hour: 8.6, phase: 'jour' },
  { hour: 15.6, phase: 'jour' },
  { hour: 17.35, phase: 'apres_midi' },
  { hour: 19.6, phase: 'crepuscule' },
  { hour: 21.25, phase: 'nuit' },
  { hour: 24.0, phase: 'nuit' },
];

// Pre-parsed integer colors for zero-regex per-frame blending
interface ParsedPhase {
  preset: PhasePreset;
  fogColor: number;
  hemiSky: number;
  hemiGround: number;
  dirColor: number;
  seaDeep: number;
  seaMid: number;
  seaCrest: number;
  seaFoam: number;
}

const PARSED_PHASES: Record<DayPhaseId, ParsedPhase> = {
  aube: parsePhase(PHASE_PRESETS.aube),
  jour: parsePhase(PHASE_PRESETS.jour),
  apres_midi: parsePhase(PHASE_PRESETS.apres_midi),
  crepuscule: parsePhase(PHASE_PRESETS.crepuscule),
  nuit: parsePhase(PHASE_PRESETS.nuit),
};

function parsePhase(preset: PhasePreset): ParsedPhase {
  return {
    preset,
    fogColor: parseHexInt(preset.fogColorHex),
    hemiSky: parseHexInt(preset.hemiSkyHex),
    hemiGround: parseHexInt(preset.hemiGroundHex),
    dirColor: parseHexInt(preset.dirColorHex),
    seaDeep: parseHexInt(preset.seaDeepHex),
    seaMid: parseHexInt(preset.seaMidHex),
    seaCrest: parseHexInt(preset.seaCrestHex),
    seaFoam: parseHexInt(preset.seaFoamHex),
  };
}

const PARSED_WEATHER_TINTS: Record<WeatherId, number> = {
  eclaircie: parseHexInt(WEATHER_PRESETS.eclaircie.fogTintHex),
  brume: parseHexInt(WEATHER_PRESETS.brume.fogTintHex),
  crachin: parseHexInt(WEATHER_PRESETS.crachin.fogTintHex),
  grain: parseHexInt(WEATHER_PRESETS.grain.fogTintHex),
};

const COL_VEIL_FOG = parseHexInt('#2c4650');
const COL_LIGHTNING_DIR = parseHexInt('#dceeff');
const COL_LIGHTNING_FOG = parseHexInt('#9db7cf');

function computeDirPositionOffset(
  hours: number,
  out: [number, number, number]
): void {
  // Daylight arc from 05h30 to 20h45 (east -> high south-west -> west)
  if (hours >= 5.5 && hours <= 20.75) {
    const p = (hours - 5.5) / (20.75 - 5.5); // 0..1
    const angle = p * Math.PI;
    out[0] = Math.cos(angle) * 58; // +58 east dawn -> -58 west dusk
    out[1] = 24 + Math.sin(angle) * 44; // elevated soft overcast angle
    out[2] = 34 + Math.sin(angle) * 14;
  } else {
    // Cool moon arc across slate-navy night sky
    const nightProgress = hours > 20.75 ? (hours - 20.75) / 8.75 : (hours + 3.25) / 8.75;
    const angle = Math.max(0, Math.min(1, nightProgress)) * Math.PI;
    out[0] = -Math.cos(angle) * 46;
    out[1] = 30 + Math.sin(angle) * 32;
    out[2] = -32 + Math.cos(angle) * 10;
  }
}

export function evaluateAtmosphere(params: {
  timeHours: number;
  weatherFrom: WeatherId;
  weatherTo: WeatherId;
  weatherBlend: number;
  veilPressure: number;
  zoneId: ZoneId;
  lightningFlash: number;
}): AtmosphereSample {
  const h = normalizeHours(params.timeHours);
  const phase = getDayPhase(h);

  // Locate surrounding day-cycle keyframes
  let k0 = PHASE_KEYFRAMES[0];
  let k1 = PHASE_KEYFRAMES[PHASE_KEYFRAMES.length - 1];
  for (let i = 0; i < PHASE_KEYFRAMES.length - 1; i++) {
    const a = PHASE_KEYFRAMES[i];
    const b = PHASE_KEYFRAMES[i + 1];
    if (h >= a.hour && h <= b.hour) {
      k0 = a;
      k1 = b;
      break;
    }
  }
  const span = Math.max(0.0001, k1.hour - k0.hour);
  const pt = k0.phase === k1.phase ? 0 : smoothstep01((h - k0.hour) / span);
  const pA = PARSED_PHASES[k0.phase];
  const pB = PARSED_PHASES[k1.phase];
  const a = pA.preset;
  const b = pB.preset;

  // Weather interpolation
  const wb = params.weatherBlend < 0 ? 0 : params.weatherBlend > 1 ? 1 : params.weatherBlend;
  const wFrom = WEATHER_PRESETS[params.weatherFrom] ?? WEATHER_PRESETS.crachin;
  const wTo = WEATHER_PRESETS[params.weatherTo] ?? WEATHER_PRESETS.crachin;
  const wRain = lerpNum(wFrom.rainIntensity, wTo.rainIntensity, wb);
  const wWind = lerpNum(wFrom.windStrength, wTo.windStrength, wb);
  const wFogDelta = lerpNum(wFrom.fogDensityDelta, wTo.fogDensityDelta, wb);
  const wFogTintInt = lerpHexInt(
    PARSED_WEATHER_TINTS[params.weatherFrom] ?? PARSED_WEATHER_TINTS.crachin,
    PARSED_WEATHER_TINTS[params.weatherTo] ?? PARSED_WEATHER_TINTS.crachin,
    wb
  );
  const wFogTintMix = lerpNum(wFrom.fogTintMix, wTo.fogTintMix, wb);
  const wExpDelta = lerpNum(wFrom.exposureDelta, wTo.exposureDelta, wb);
  const wDirMult = lerpNum(wFrom.dirIntensityMult, wTo.dirIntensityMult, wb);
  const wHemiMult = lerpNum(wFrom.hemiIntensityMult, wTo.hemiIntensityMult, wb);
  const wWaveScale = lerpNum(wFrom.waveScale, wTo.waveScale, wb);
  const wSeagullMult = lerpNum(wFrom.seagullMult, wTo.seagullMult, wb);
  const wTintR = lerpNum(wFrom.plateTintMult[0], wTo.plateTintMult[0], wb);
  const wTintG = lerpNum(wFrom.plateTintMult[1], wTo.plateTintMult[1], wb);
  const wTintB = lerpNum(wFrom.plateTintMult[2], wTo.plateTintMult[2], wb);
  const wWindowAdd = lerpNum(wFrom.windowGlowAdd, wTo.windowGlowAdd, wb);

  const veil = Math.max(0, Math.min(1, params.veilPressure / 100));
  const flash = Math.max(0, Math.min(1, params.lightningFlash));
  const headlandBoost = params.zoneId === 'pen_hir' || params.zoneId === 'roch_ruz' ? 1 : 0;

  // Base day-cycle values
  const nightFactor = lerpNum(a.nightFactor, b.nightFactor, pt);
  const windowGlow = Math.max(
    0,
    Math.min(1, lerpNum(a.windowGlow, b.windowGlow, pt) + wWindowAdd * (1 - nightFactor * 0.5))
  );

  // Colors with weather tint, subtle veil pressure, and lightning flash
  let fogInt = lerpHexInt(pA.fogColor, pB.fogColor, pt);
  // Keep storm darkness grounded softly at night without over-brightening
  const effectiveFogTintMix = wFogTintMix * (1.0 - nightFactor * 0.45);
  fogInt = lerpHexInt(fogInt, wFogTintInt, effectiveFogTintMix);
  if (veil > 0.01) {
    fogInt = lerpHexInt(fogInt, COL_VEIL_FOG, veil * 0.24);
  }
  if (flash > 0.005) {
    fogInt = lerpHexInt(fogInt, COL_LIGHTNING_FOG, flash * 0.48);
  }

  let hemiSkyInt = lerpHexInt(pA.hemiSky, pB.hemiSky, pt);
  hemiSkyInt = lerpHexInt(hemiSkyInt, wFogTintInt, effectiveFogTintMix * 0.55);
  const hemiGroundInt = lerpHexInt(pA.hemiGround, pB.hemiGround, pt);

  let dirColInt = lerpHexInt(pA.dirColor, pB.dirColor, pt);
  if (flash > 0.005) {
    dirColInt = lerpHexInt(dirColInt, COL_LIGHTNING_DIR, flash * 0.85);
  }

  // Sea colors deepen gently under storm / veil
  const seaStormMix = Math.max(0, (wRain - 0.5) * 0.28 + veil * 0.14);
  const seaDeepInt = lerpHexInt(lerpHexInt(pA.seaDeep, pB.seaDeep, pt), COL_VEIL_FOG, seaStormMix * 0.5);
  const seaMidInt = lerpHexInt(lerpHexInt(pA.seaMid, pB.seaMid, pt), COL_VEIL_FOG, seaStormMix * 0.45);
  const seaCrestInt = lerpHexInt(lerpHexInt(pA.seaCrest, pB.seaCrest, pt), wFogTintInt, seaStormMix * 0.35);
  const seaFoamInt = lerpHexInt(pA.seaFoam, pB.seaFoam, pt);

  const fogDensity = Math.max(
    0.0018,
    lerpNum(a.fogDensity, b.fogDensity, pt) + wFogDelta + veil * 0.0024 + headlandBoost * 0.0005
  );

  const hemiIntensity =
    lerpNum(a.hemiIntensity, b.hemiIntensity, pt) * wHemiMult * (1 - veil * 0.08) + flash * 0.92;
  const dirIntensity =
    lerpNum(a.dirIntensity, b.dirIntensity, pt) * wDirMult * (1 - veil * 0.08) + flash * 2.5;
  const exposure = Math.max(
    0.85,
    Math.min(1.65, lerpNum(a.exposure, b.exposure, pt) + wExpDelta - veil * 0.04 + flash * 0.42)
  );

  const dirPositionOffset: [number, number, number] = [0, 0, 0];
  computeDirPositionOffset(h, dirPositionOffset);

  const plateTintRgb: [number, number, number] = [
    Math.min(1.45, lerpNum(a.plateTintRgb[0], b.plateTintRgb[0], pt) * wTintR * (1 - veil * 0.09) + flash * 0.28),
    Math.min(1.45, lerpNum(a.plateTintRgb[1], b.plateTintRgb[1], pt) * wTintG * (1 - veil * 0.03) + flash * 0.32),
    Math.min(1.45, lerpNum(a.plateTintRgb[2], b.plateTintRgb[2], pt) * wTintB + flash * 0.38),
  ];

  const seagullActivity = Math.max(
    0,
    Math.min(1, lerpNum(a.seagullActivity, b.seagullActivity, pt) * wSeagullMult * (1 - veil * 0.35))
  );

  return {
    phase,
    nightFactor,
    windowGlow,
    fogColorHex: intToHex(fogInt),
    fogDensity,
    hemiSkyHex: intToHex(hemiSkyInt),
    hemiGroundHex: intToHex(hemiGroundInt),
    hemiIntensity,
    dirColorHex: intToHex(dirColInt),
    dirIntensity,
    dirPositionOffset,
    seaDeepHex: intToHex(seaDeepInt),
    seaMidHex: intToHex(seaMidInt),
    seaCrestHex: intToHex(seaCrestInt),
    seaFoamHex: intToHex(seaFoamInt),
    waveScale: wWaveScale + veil * 0.14 + headlandBoost * 0.14,
    rainIntensity: Math.max(0, Math.min(1, wRain)),
    windStrength: Math.max(0, Math.min(1, wWind + headlandBoost * 0.12)),
    exposure,
    plateTintRgb,
    seagullActivity,
  };
}
