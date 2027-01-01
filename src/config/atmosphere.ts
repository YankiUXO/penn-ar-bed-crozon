import type { ZoneId } from './worldContract';

export type WeatherId = 'eclaircie' | 'brume' | 'crachin' | 'grain';
export type DayPhaseId = 'aube' | 'jour' | 'apres_midi' | 'crepuscule' | 'nuit';

export interface AtmosphereSample {
  phase: DayPhaseId;
  nightFactor: number;
  windowGlow: number;
  fogColorHex: string;
  fogDensity: number;
  fogHeightFalloff: number;
  cloudShadowStrength: number;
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
  fogHeightFalloff: number;
  cloudShadowStrength: number;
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
  fogHeightFalloffDelta: number;
  cloudShadowMult: number;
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

/** 09h30 — crisp pearl-warm Breton morning */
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
  // Cool misty rose-pearl morning with crisp cobblestone & shadow relief
  aube: {
    nightFactor: 0.24,
    windowGlow: 0.42,
    fogColorHex: '#9ba8b8',
    fogDensity: 0.0030,
    fogHeightFalloff: 0.12,
    cloudShadowStrength: 0.22,
    hemiSkyHex: '#b4c0d6',
    hemiGroundHex: '#474650',
    hemiIntensity: 0.68,
    dirColorHex: '#f0b89e',
    dirIntensity: 1.14,
    seaDeepHex: '#183044',
    seaMidHex: '#2f5066',
    seaCrestHex: '#8496a8',
    seaFoamHex: '#e6d8d2',
    exposure: 1.05,
    plateTintRgb: [1.01, 0.96, 0.99],
    seagullActivity: 0.72,
  },
  // Crisp pearl-warm overcast break (no milky haze wash over plaza stones)
  jour: {
    nightFactor: 0.0,
    windowGlow: 0.06,
    fogColorHex: '#869cab',
    fogDensity: 0.0020,
    fogHeightFalloff: 0.07,
    cloudShadowStrength: 0.42,
    hemiSkyHex: '#8cb0cf',
    hemiGroundHex: '#3e4a4f',
    hemiIntensity: 0.80,
    dirColorHex: '#fff2de',
    dirIntensity: 1.46,
    seaDeepHex: '#153647',
    seaMidHex: '#285a6b',
    seaCrestHex: '#6999a8',
    seaFoamHex: '#dce6ea',
    exposure: 1.08,
    plateTintRgb: [1.0, 0.99, 0.97],
    seagullActivity: 1.0,
  },
  // Distinct golden-slate raking hour: warm low sun vs cool steel-blue shadows
  apres_midi: {
    nightFactor: 0.14,
    windowGlow: 0.28,
    fogColorHex: '#7d8a9c',
    fogDensity: 0.0024,
    fogHeightFalloff: 0.09,
    cloudShadowStrength: 0.34,
    hemiSkyHex: '#5b7699',
    hemiGroundHex: '#34363e',
    hemiIntensity: 0.60,
    dirColorHex: '#ffbe78',
    dirIntensity: 1.44,
    seaDeepHex: '#132a3d',
    seaMidHex: '#244a62',
    seaCrestHex: '#7c8d9e',
    seaFoamHex: '#e3d5c4',
    exposure: 1.06,
    plateTintRgb: [1.05, 0.96, 0.89],
    seagullActivity: 0.84,
  },
  // Slate-indigo twilight with glowing amber hearths & fanals
  crepuscule: {
    nightFactor: 0.62,
    windowGlow: 0.92,
    fogColorHex: '#3e4d62',
    fogDensity: 0.0062,
    fogHeightFalloff: 0.20,
    cloudShadowStrength: 0.12,
    hemiSkyHex: '#546682',
    hemiGroundHex: '#322b29',
    hemiIntensity: 0.60,
    dirColorHex: '#d99164',
    dirIntensity: 0.78,
    seaDeepHex: '#0e2234',
    seaMidHex: '#1c3a4f',
    seaCrestHex: '#4f6478',
    seaFoamHex: '#bcae9f',
    exposure: 1.02,
    plateTintRgb: [0.91, 0.85, 0.88],
    seagullActivity: 0.28,
  },
  // Crisp silver-blue moonlight (no muddy sepia)
  nuit: {
    nightFactor: 1.0,
    windowGlow: 1.0,
    fogColorHex: '#1e2c40',
    fogDensity: 0.0064,
    fogHeightFalloff: 0.12,
    cloudShadowStrength: 0.0,
    hemiSkyHex: '#4f6d94',
    hemiGroundHex: '#18212e',
    hemiIntensity: 0.58,
    dirColorHex: '#9bbce0',
    dirIntensity: 0.72,
    seaDeepHex: '#091624',
    seaMidHex: '#13283f',
    seaCrestHex: '#355270',
    seaFoamHex: '#7d98b5',
    exposure: 1.02,
    plateTintRgb: [0.68, 0.78, 0.94],
    seagullActivity: 0.04,
  },
};

export const WEATHER_PRESETS: Record<WeatherId, WeatherPreset> = {
  eclaircie: {
    rainIntensity: 0.0,
    windStrength: 0.25,
    fogDensityDelta: -0.0008,
    fogHeightFalloffDelta: -0.02,
    cloudShadowMult: 1.0,
    fogTintHex: '#95adc0',
    fogTintMix: 0.18,
    exposureDelta: 0.04, // caps jour+eclaircie at 1.12 (never chalky 1.30)
    dirIntensityMult: 1.06,
    hemiIntensityMult: 0.96,
    waveScale: 0.90,
    seagullMult: 1.15,
    plateTintMult: [1.02, 1.01, 1.00],
    windowGlowAdd: 0.0,
  },
  brume: {
    rainIntensity: 0.05,
    windStrength: 0.18,
    fogDensityDelta: 0.0088, // keeps jour+brume dramatic at 0.0108
    fogHeightFalloffDelta: 0.27, // stratified 0.34 shore mist during day
    cloudShadowMult: 0.30,
    fogTintHex: '#8d9ca8',
    fogTintMix: 0.48,
    exposureDelta: -0.02,
    dirIntensityMult: 0.78,
    hemiIntensityMult: 1.02,
    waveScale: 0.78,
    seagullMult: 0.65,
    plateTintMult: [0.95, 0.97, 0.99],
    windowGlowAdd: 0.16,
  },
  crachin: {
    rainIntensity: 0.48,
    windStrength: 0.50,
    fogDensityDelta: 0.0010,
    fogHeightFalloffDelta: 0.04,
    cloudShadowMult: 0.95,
    fogTintHex: '#738796',
    fogTintMix: 0.22,
    exposureDelta: -0.03,
    dirIntensityMult: 0.88,
    hemiIntensityMult: 0.94,
    waveScale: 1.05,
    seagullMult: 0.85,
    plateTintMult: [0.95, 0.98, 1.01],
    windowGlowAdd: 0.12,
  },
  grain: {
    rainIntensity: 1.0,
    windStrength: 1.0,
    fogDensityDelta: 0.0046,
    fogHeightFalloffDelta: 0.08,
    cloudShadowMult: 0.45,
    fogTintHex: '#4f6170',
    fogTintMix: 0.68,
    exposureDelta: -0.22,
    dirIntensityMult: 0.48,
    hemiIntensityMult: 0.68,
    waveScale: 2.03, // +0.55 heavy Atlantic squall swell
    seagullMult: 0.12,
    plateTintMult: [0.76, 0.82, 0.90],
    windowGlowAdd: 0.42,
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
  // Daylight arc from 05h30 to 20h45 (low East dawn -> high noon -> low West/SW raking afternoon)
  if (hours >= 5.5 && hours <= 20.75) {
    const p = (hours - 5.5) / (20.75 - 5.5); // 0..1
    const angle = p * Math.PI;
    const s = Math.sin(angle);
    out[0] = Math.cos(angle) * 68; // +68 East dawn -> -68 West/SW dusk
    out[1] = 14 + Math.pow(s, 3.2) * 44; // dramatic low raking angle at aube/apres_midi/dusk
    out[2] = 10 + s * 26;
  } else {
    // Cool moon arc across slate-navy night sky
    const nightProgress = hours > 20.75 ? (hours - 20.75) / 8.75 : (hours + 3.25) / 8.75;
    const angle = Math.max(0, Math.min(1, nightProgress)) * Math.PI;
    out[0] = -Math.cos(angle) * 50;
    out[1] = 28 + Math.sin(angle) * 30;
    out[2] = -28 + Math.cos(angle) * 12;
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
  const wFogHeightDelta = lerpNum(wFrom.fogHeightFalloffDelta, wTo.fogHeightFalloffDelta, wb);
  const wCloudShadowMult = lerpNum(wFrom.cloudShadowMult, wTo.cloudShadowMult, wb);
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
  // Keep night fog deep silver-navy so brighter daytime storm tints don't wash out midnight
  const effectiveFogTintMix = wFogTintMix * (1.0 - nightFactor * 0.72);
  fogInt = lerpHexInt(fogInt, wFogTintInt, effectiveFogTintMix);
  if (veil > 0.01) {
    fogInt = lerpHexInt(fogInt, COL_VEIL_FOG, veil * 0.24);
  }
  if (flash > 0.005) {
    fogInt = lerpHexInt(fogInt, COL_LIGHTNING_FOG, flash * 0.52);
  }

  let hemiSkyInt = lerpHexInt(pA.hemiSky, pB.hemiSky, pt);
  hemiSkyInt = lerpHexInt(hemiSkyInt, wFogTintInt, effectiveFogTintMix * 0.55);
  const hemiGroundInt = lerpHexInt(pA.hemiGround, pB.hemiGround, pt);

  let dirColInt = lerpHexInt(pA.dirColor, pB.dirColor, pt);
  if (flash > 0.005) {
    dirColInt = lerpHexInt(dirColInt, COL_LIGHTNING_DIR, flash * 0.88);
  }

  // Sea colors deepen gently under storm / veil
  const seaStormMix = Math.max(0, (wRain - 0.5) * 0.34 + veil * 0.14);
  const seaDeepInt = lerpHexInt(lerpHexInt(pA.seaDeep, pB.seaDeep, pt), COL_VEIL_FOG, seaStormMix * 0.55);
  const seaMidInt = lerpHexInt(lerpHexInt(pA.seaMid, pB.seaMid, pt), COL_VEIL_FOG, seaStormMix * 0.48);
  const seaCrestInt = lerpHexInt(lerpHexInt(pA.seaCrest, pB.seaCrest, pt), wFogTintInt, seaStormMix * 0.35);
  const seaFoamInt = lerpHexInt(pA.seaFoam, pB.seaFoam, pt);

  const fogDensity = Math.max(
    0.0011,
    lerpNum(a.fogDensity, b.fogDensity, pt) + wFogDelta + veil * 0.0024 + headlandBoost * 0.0005
  );
  const fogHeightFalloff = Math.max(
    0.05,
    Math.min(0.65, lerpNum(a.fogHeightFalloff, b.fogHeightFalloff, pt) + wFogHeightDelta)
  );
  const cloudShadowStrength = Math.max(
    0,
    Math.min(
      1,
      lerpNum(a.cloudShadowStrength, b.cloudShadowStrength, pt) *
        wCloudShadowMult *
        Math.max(0, 1 - nightFactor * 1.15)
    )
  );

  const hemiIntensity =
    lerpNum(a.hemiIntensity, b.hemiIntensity, pt) * wHemiMult * (1 - veil * 0.08) + flash * 1.15;
  const dirIntensity =
    lerpNum(a.dirIntensity, b.dirIntensity, pt) * wDirMult * (1 - veil * 0.08) + flash * 3.1;
  // Cap base non-flash exposure at 1.12 (never chalky under eclaircie) while keeping grain floor at 0.72
  const baseExposure = Math.max(
    0.72,
    Math.min(1.12, lerpNum(a.exposure, b.exposure, pt) + wExpDelta - veil * 0.04)
  );
  const exposure = Math.min(1.52, baseExposure + flash * 0.48);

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
    fogHeightFalloff,
    cloudShadowStrength,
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
