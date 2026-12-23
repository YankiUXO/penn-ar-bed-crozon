import type { ClassId } from './classes';
import type { ConsumableId } from './consumables';
import { getTerrainHeight, type Vec3Tuple, type WorldRegionId } from './crozonWorld';
import type { ForageMaterialId } from './foraging';

// ============================================================================
// OVERWORLD EXPLORATION SECRETS & MEGALITHIC PUZZLES (V15)
// Rewards [R] exploration spells & Belt Lantern outside combat across all 5 regions.
// Pure TypeScript config (zero Three.js runtime deps).
// ============================================================================

export type WorldSecretKind = 'spectral_cache' | 'fractured_cairn' | 'standing_stones';

export interface StandingStoneGlyphNode {
  index: 0 | 1 | 2;
  glyphName: string;
  glyphSymbol: string;
  /** Local X offset from the secret center (meters) */
  dx: number;
  /** Local Z offset from the secret center (meters) */
  dz: number;
}

export interface SecretLoreEntry {
  id: string;
  title: string;
  excerpt: string;
  region: WorldRegionId;
}

interface WorldSecretBase {
  id: string;
  kind: WorldSecretKind;
  title: string;
  subtitle: string;
  regionId: WorldRegionId;
  x: number;
  z: number;
  interactRadius: number;
  /** Recommended class whose signature spell resonates with this secret (any class can still solve via [R] / Lantern / [E]) */
  favoredClassId: ClassId;
  activationHint: string;
  xpReward: number;
  essenceYs: number;
  materialRewards: Partial<Record<ForageMaterialId, number>>;
  consumableReward?: ConsumableId;
  loreEntry: SecretLoreEntry;
  seed: number;
}

export interface SpectralCacheSecretDef extends WorldSecretBase {
  kind: 'spectral_cache';
  /** Distance from which an active Belt Lantern begins revealing faint spectral footprints */
  lanternRevealRadius: number;
  /** Distance from which [R] overworld spell pulse reveals the buried cache */
  spellRevealRadius: number;
}

export interface FracturedCairnSecretDef extends WorldSecretBase {
  kind: 'fractured_cairn';
  /** Radius for [R] overworld spell pulse or heavy strike shatter */
  shatterRadius: number;
}

export interface StandingStonesSecretDef extends WorldSecretBase {
  kind: 'standing_stones';
  /** 3 resonant megalith stones forming a small circle around (x, z) */
  stones: readonly [StandingStoneGlyphNode, StandingStoneGlyphNode, StandingStoneGlyphNode];
  /** Required attunement sequence referencing stone `index` (0, 1, 2) */
  attuneOrder: readonly [0 | 1 | 2, 0 | 1 | 2, 0 | 1 | 2];
  /** Poetic Breton clue displayed when inspecting the central altar or pulsing [R] */
  riddleHint: string;
}

export type WorldSecretDef =
  | SpectralCacheSecretDef
  | FracturedCairnSecretDef
  | StandingStonesSecretDef;

/**
 * 11 deterministic overworld secrets spanning all 5 Finistère regions:
 * - 4 'spectral_cache' (revealed by [R] Voile des Ronces / spell pulse OR active Belt Lantern)
 * - 4 'fractured_cairn' (shattered by [R] Onde de Granit / spell pulse / heavy strike)
 * - 3 'standing_stones' (3-stone resonant glyph sequence via [R] or [E])
 */
export const WORLD_SECRETS: ReadonlyArray<WorldSecretDef> = [
  // ==========================================================================
  // SPECTRAL CACHES (4)
  // ==========================================================================
  {
    id: 'secret_cache_barrow',
    kind: 'spectral_cache',
    title: 'Cache des Guetteurs de Cornouaille',
    subtitle: 'Piste spectrale · Tumulus des Landes',
    regionId: 'barrow',
    x: -19.5,
    z: 44.5,
    interactRadius: 2.8,
    lanternRevealRadius: 9.0,
    spellRevealRadius: 14.0,
    favoredClassId: 'ombrier-yeun',
    activationHint:
      'Allumez la Lanterne de ceinture ou lancez votre sort d’exploration [R] pour révéler la cache enfouie.',
    xpReward: 40,
    essenceYs: 1,
    materialRewards: { pommes_ker_ys: 2, bruyere_crozon: 1 },
    consumableReward: 'huile_lanterne',
    loreEntry: {
      id: 'lore_secret_cache_barrow',
      title: 'Cache des Guetteurs de Cornouaille',
      excerpt:
        "Sous la bruyère du Tumulus, la lueur de la lanterne fait surgir des empreintes d'écume pâle menant à une bourse de cuir scellée. Les veilleurs d'autrefois enterraient leur huile loin des brumes de la grève.",
      region: 'barrow',
    },
    seed: 901,
  },
  {
    id: 'secret_cache_cove',
    kind: 'spectral_cache',
    title: "Sépulture de l'Écume",
    subtitle: 'Piste spectrale · Belvédère de la Crique',
    regionId: 'cove',
    x: 3.0,
    z: 32.0,
    interactRadius: 2.8,
    lanternRevealRadius: 9.0,
    spellRevealRadius: 14.0,
    favoredClassId: 'ombrier-yeun',
    activationHint:
      'Des traces bleuâtres glissent sur le replat du belvédère : utilisez la Lanterne ou [R] pour dissiper le voile.',
    xpReward: 45,
    essenceYs: 1,
    materialRewards: { sel_iroise: 2, bruyere_crozon: 1 },
    consumableReward: 'cidre_ker_ys',
    loreEntry: {
      id: 'lore_secret_cache_cove',
      title: "Sépulture de l'Écume",
      excerpt:
        "Au revers du promontoire du Menhir repose le viatique d'un passeur qui refusa d'abandonner la crique la nuit où les flèches d'Ys sombrèrent.",
      region: 'cove',
    },
    seed: 909,
  },
  {
    id: 'secret_cache_yeun',
    kind: 'spectral_cache',
    title: 'Offrande du Marais Noir',
    subtitle: 'Piste spectrale · Berges du Yeun Elez',
    regionId: 'yeun_elez',
    x: 155.0,
    z: 392.0,
    interactRadius: 3.0,
    lanternRevealRadius: 10.0,
    spellRevealRadius: 15.0,
    favoredClassId: 'ombrier-yeun',
    activationHint:
      'La tourbe frémit sous une lueur pâle : passez la Lanterne allumée ou pulsez [R] pour déterrer le dépôt.',
    xpReward: 55,
    essenceYs: 2,
    materialRewards: { tourbe_noire: 3 },
    consumableReward: 'baume_tourbe',
    loreEntry: {
      id: 'lore_secret_cache_yeun',
      title: 'Offrande du Marais Noir',
      excerpt:
        "Près du seuil tourbeux du Yeun Elez, les druides déposaient jadis des fioles d'essence et des mottes bénies pour apaiser les passeurs sans nom qui longent les passerelles.",
      region: 'yeun_elez',
    },
    seed: 917,
  },
  {
    id: 'secret_cache_brasparts',
    kind: 'spectral_cache',
    title: 'Relique du Pèlerin de Brasparts',
    subtitle: 'Piste spectrale · Versant Nord de Brasparts',
    regionId: 'brasparts',
    x: 184.0,
    z: 144.0,
    interactRadius: 3.0,
    lanternRevealRadius: 10.0,
    spellRevealRadius: 15.0,
    favoredClassId: 'ombrier-yeun',
    activationHint:
      'Un cairn fantôme vacille dans la bruine : éclairez-le à la Lanterne ou invoquez [R].',
    xpReward: 50,
    essenceYs: 1,
    materialRewards: { tourbe_noire: 2, bruyere_crozon: 2 },
    consumableReward: 'huile_lanterne',
    loreEntry: {
      id: 'lore_secret_cache_brasparts',
      title: 'Relique du Pèlerin de Brasparts',
      excerpt:
        "Un ancien pèlerin gravissant le Mont Saint-Michel avait dissimulé ce coffret hors du sentier battu, craignant que les hurleurs du Voile ne lui volent son feu.",
      region: 'brasparts',
    },
    seed: 925,
  },

  // ==========================================================================
  // FRACTURED CAIRNS (4)
  // ==========================================================================
  {
    id: 'secret_cairn_creek',
    kind: 'fractured_cairn',
    title: 'Cairn Fendu du Vallon',
    subtitle: 'Amas granitique fissuré · Ruisseau de Ker-Ys',
    regionId: 'creek',
    x: 13.5,
    z: 67.5,
    interactRadius: 3.0,
    shatterRadius: 5.5,
    favoredClassId: 'garde-menhir',
    activationHint:
      'Brisez ce cairn fissuré par une frappe lourde ou votre impulsion runique [R] (Onde de Granit).',
    xpReward: 40,
    essenceYs: 1,
    materialRewards: { pommes_ker_ys: 2, sel_iroise: 1 },
    consumableReward: 'cidre_ker_ys',
    loreEntry: {
      id: 'lore_secret_cairn_creek',
      title: 'Cairn Fendu du Vallon',
      excerpt:
        "Les pierres fendues du vallon recelaient un creuset d'airain enfoui depuis le temps où la rivière marquait la frontière entre les terres du hameau et la lande sauvage.",
      region: 'creek',
    },
    seed: 941,
  },
  {
    id: 'secret_cairn_penhir',
    kind: 'fractured_cairn',
    title: 'Cairn Écroulé de Pen-Hir',
    subtitle: 'Grès armoricain fendu · Pointe de Pen-Hir',
    regionId: 'pen_hir',
    x: -248.0,
    z: 96.0,
    interactRadius: 3.2,
    shatterRadius: 6.0,
    favoredClassId: 'garde-menhir',
    activationHint:
      'Le grès tremble d’une lueur interne : fracassez le cairn avec [R] ou une attaque lourde.',
    xpReward: 50,
    essenceYs: 1,
    materialRewards: { sel_iroise: 2, bruyere_crozon: 2 },
    consumableReward: 'sel_iroise',
    loreEntry: {
      id: 'lore_secret_cairn_penhir',
      title: 'Cairn Écroulé de Pen-Hir',
      excerpt:
        "Bâti par les guetteurs de falaise pour abriter leur réserve de sel et de pierres à feu, ce cairn s'était refermé sous la pression du vent d'ouest.",
      region: 'pen_hir',
    },
    seed: 949,
  },
  {
    id: 'secret_cairn_brasparts',
    kind: 'fractured_cairn',
    title: 'Cairn des Brumes Hautes',
    subtitle: 'Roc fendu · Épaulement de Brasparts',
    regionId: 'brasparts',
    x: 288.0,
    z: 294.0,
    interactRadius: 3.2,
    shatterRadius: 6.0,
    favoredClassId: 'garde-menhir',
    activationHint:
      'Une faille cyan court dans la roche : pulvérisez l’amas par [R] ou une frappe lourde.',
    xpReward: 55,
    essenceYs: 2,
    materialRewards: { tourbe_noire: 2, bruyere_crozon: 2 },
    consumableReward: 'baume_tourbe',
    loreEntry: {
      id: 'lore_secret_cairn_brasparts',
      title: 'Cairn des Brumes Hautes',
      excerpt:
        "À mi-chemin entre la chapelle de Brasparts et les crêtes de l'est, les bâtisseurs avaient muré une essence captive afin d'empêcher les brumes du Yeun d'escalader le dôme.",
      region: 'brasparts',
    },
    seed: 957,
  },
  {
    id: 'secret_cairn_roch_ruz',
    kind: 'fractured_cairn',
    title: 'Cairn de Quartz Brisé',
    subtitle: "Quartzite pâle fendu · Monts d'Arrée",
    regionId: 'roch_ruz',
    x: 524.0,
    z: 430.0,
    interactRadius: 3.2,
    shatterRadius: 6.0,
    favoredClassId: 'garde-menhir',
    activationHint:
      'Faites éclater la coque de quartzite pâle à l’aide de [R] ou d’une frappe lourde.',
    xpReward: 60,
    essenceYs: 2,
    materialRewards: { bruyere_crozon: 3, sel_iroise: 2 },
    consumableReward: 'sel_iroise',
    loreEntry: {
      id: 'lore_secret_cairn_roch_ruz',
      title: 'Cairn de Quartz Brisé',
      excerpt:
        "Sous les éclats blancs des Arrée dormait un cœur d'Essence d'Ys purifié par le vent d'altitude, vestige des anciens guetteurs de Roc'h Ruz.",
      region: 'roch_ruz',
    },
    seed: 965,
  },

  // ==========================================================================
  // STANDING-STONE MINI-PUZZLES (3)
  // ==========================================================================
  {
    id: 'secret_stones_crozon',
    kind: 'standing_stones',
    title: 'Triade de la Lande de Crozon',
    subtitle: 'Pierres résonantes · Landes du Tumulus',
    regionId: 'barrow',
    x: 24.0,
    z: 61.5,
    interactRadius: 3.0,
    favoredClassId: 'barde-tisseur',
    activationHint:
      'Accordez les trois pierres levées dans l’ordre gravé (Marée → Lande → Menhir) via [E] ou [R].',
    riddleHint:
      '«\u00a0D’abord l’Écume qui monte, puis la Lande qui retient, enfin le Menhir qui scelle.\u00a0»',
    stones: [
      { index: 0, glyphName: 'Glyphe de la Lande', glyphSymbol: '᚛', dx: -3.6, dz: -1.8 },
      { index: 1, glyphName: "Glyphe de l'Écume", glyphSymbol: '≈', dx: 3.6, dz: -1.8 },
      { index: 2, glyphName: 'Glyphe du Menhir', glyphSymbol: 'ᛏ', dx: 0.0, dz: 3.8 },
    ],
    attuneOrder: [1, 0, 2],
    xpReward: 55,
    essenceYs: 2,
    materialRewards: { bruyere_crozon: 2, pommes_ker_ys: 2 },
    consumableReward: 'huile_lanterne',
    loreEntry: {
      id: 'lore_secret_stones_crozon',
      title: 'Triade de la Lande de Crozon',
      excerpt:
        "Lorsque les trois stèles chantent dans le bon ordre, un accord sourd parcourt la lande comme un écho de harpe celtique, libérant l'essence scellée au centre du triangle.",
      region: 'barrow',
    },
    seed: 981,
  },
  {
    id: 'secret_stones_penhir',
    kind: 'standing_stones',
    title: 'Cercle des Trois Vents de Pen-Hir',
    subtitle: 'Pierres résonantes · Plateau de Pen-Hir',
    regionId: 'pen_hir',
    x: -210.0,
    z: 90.0,
    interactRadius: 3.2,
    favoredClassId: 'barde-tisseur',
    activationHint:
      'Éveillez les trois menhirs dans l’ordre des vents (Suroît → Sel → Falaise) via [E] ou [R].',
    riddleHint:
      '«\u00a0Le Suroît souffle le premier, le Sel mord le second, la Falaise répond la dernière.\u00a0»',
    stones: [
      { index: 0, glyphName: 'Glyphe de la Falaise', glyphSymbol: '▲', dx: -3.8, dz: 2.2 },
      { index: 1, glyphName: 'Glyphe du Suroît', glyphSymbol: '∿', dx: 0.0, dz: -4.0 },
      { index: 2, glyphName: 'Glyphe du Sel', glyphSymbol: '❖', dx: 3.8, dz: 2.2 },
    ],
    attuneOrder: [1, 2, 0],
    xpReward: 60,
    essenceYs: 2,
    materialRewards: { sel_iroise: 2, bruyere_crozon: 2 },
    consumableReward: 'sel_iroise',
    loreEntry: {
      id: 'lore_secret_stones_penhir',
      title: 'Cercle des Trois Vents de Pen-Hir',
      excerpt:
        "Dressées face à l'Iroise par les marins-druides d'avant le déluge, ces trois pierres servaient à apaiser les grains avant de franchir les Tas de Pois.",
      region: 'pen_hir',
    },
    seed: 989,
  },
  {
    id: 'secret_stones_arree',
    kind: 'standing_stones',
    title: 'Alignement de Trévézel',
    subtitle: "Pierres résonantes · Confins de Roc'h Ruz",
    regionId: 'roch_ruz',
    x: 512.0,
    z: 538.0,
    interactRadius: 3.2,
    favoredClassId: 'barde-tisseur',
    activationHint:
      'Faites résonner les trois aiguilles de quartz (Tourbe → Quartz → Cloche) via [E] ou [R].',
    riddleHint:
      '«\u00a0De la Tourbe noire naît la veille, sur le Quartz blanc s’élève le chant, par la Cloche tombe le Voile.\u00a0»',
    stones: [
      { index: 0, glyphName: 'Glyphe de la Cloche', glyphSymbol: 'ᛟ', dx: 4.0, dz: -1.6 },
      { index: 1, glyphName: 'Glyphe du Quartz', glyphSymbol: '◈', dx: -0.4, dz: 4.0 },
      { index: 2, glyphName: 'Glyphe de la Tourbe', glyphSymbol: 'ᚲ', dx: -3.8, dz: -2.0 },
    ],
    attuneOrder: [2, 1, 0],
    xpReward: 65,
    essenceYs: 2,
    materialRewards: { tourbe_noire: 2, bruyere_crozon: 2, sel_iroise: 1 },
    consumableReward: 'huile_lanterne',
    loreEntry: {
      id: 'lore_secret_stones_arree',
      title: 'Alignement de Trévézel',
      excerpt:
        "Sur ce plateau battu par le vent d'est, les trois aiguilles de quartzite pâle répondent en harmonie au clocher de Brasparts et ravivent la mémoire intacte de l'Armorique.",
      region: 'roch_ruz',
    },
    seed: 997,
  },
];

export function getWorldSecretById(id: string): WorldSecretDef | undefined {
  return WORLD_SECRETS.find((secret) => secret.id === id);
}

export function getWorldSecretPosition(secret: Pick<WorldSecretDef, 'x' | 'z'>): Vec3Tuple {
  return {
    x: secret.x,
    y: getTerrainHeight(secret.x, secret.z),
    z: secret.z,
  };
}

export function getStandingStoneWorldPosition(
  secret: StandingStonesSecretDef,
  stoneIndex: 0 | 1 | 2
): Vec3Tuple {
  const stone = secret.stones[stoneIndex];
  const wx = secret.x + stone.dx;
  const wz = secret.z + stone.dz;
  return {
    x: wx,
    y: getTerrainHeight(wx, wz),
    z: wz,
  };
}

export function getWorldSecretsByKind<K extends WorldSecretKind>(
  kind: K
): Array<Extract<WorldSecretDef, { kind: K }>> {
  return WORLD_SECRETS.filter(
    (secret): secret is Extract<WorldSecretDef, { kind: K }> => secret.kind === kind
  );
}

export function getWorldSecretsByRegion(regionId: WorldRegionId): WorldSecretDef[] {
  return WORLD_SECRETS.filter((secret) => secret.regionId === regionId);
}
