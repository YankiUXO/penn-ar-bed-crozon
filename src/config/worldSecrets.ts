import crozonEntities from '../../data/world/crozon_rade.entities.json';
import penHirEntities from '../../data/world/pen_hir.entities.json';
import type { ClassId } from './classes';
import type { ConsumableId } from './consumables';
import type { ForageMaterialId, Vec2Tuple } from './foraging';
import type { WorldRegionId, ZoneId } from './worldContract';

// ============================================================================
// OVERWORLD EXPLORATION SECRETS & MEGALITHIC PUZZLES (V2 HD-2D)
// favoredClassId grants tangible +1 Essence d'Ys & instant reveal metadata.
// Playable zone coordinates are sourced from data/world/*.entities.json.
// Zero Three.js / zero DEM runtime deps.
// ============================================================================

export type WorldSecretKind = 'spectral_cache' | 'fractured_cairn' | 'standing_stones';

export interface StandingStoneGlyphNode {
  index: 0 | 1 | 2;
  glyphName: string;
  glyphSymbol: string;
  dx: number;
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
  zoneId: ZoneId;
  regionId: WorldRegionId;
  x: number;
  z: number;
  interactRadius: number;
  favoredClassId: ClassId;
  favoredEssenceBonus: number;
  favoredInstantReveal: boolean;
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
  lanternRevealRadius: number;
  spellRevealRadius: number;
}

export interface FracturedCairnSecretDef extends WorldSecretBase {
  kind: 'fractured_cairn';
  shatterRadius: number;
}

export interface StandingStonesSecretDef extends WorldSecretBase {
  kind: 'standing_stones';
  stones: readonly [StandingStoneGlyphNode, StandingStoneGlyphNode, StandingStoneGlyphNode];
  attuneOrder: readonly [0 | 1 | 2, 0 | 1 | 2, 0 | 1 | 2];
  riddleHint: string;
}

export type WorldSecretDef =
  | SpectralCacheSecretDef
  | FracturedCairnSecretDef
  | StandingStonesSecretDef;

export const WORLD_SECRETS: ReadonlyArray<WorldSecretDef> = [
  // ==========================================================================
  // VERTICAL SLICE SECRETS IN `crozon_rade`
  // ==========================================================================
  {
    id: 'spectral_cache_chapel',
    kind: 'spectral_cache',
    title: 'Cache Spectrale de la Chapelle',
    subtitle: "Piste spectrale · Îlot de la Chapelle",
    zoneId: 'crozon_rade',
    regionId: 'cove',
    x: crozonEntities.secrets.spectral_cache_chapel.x,
    z: crozonEntities.secrets.spectral_cache_chapel.z,
    interactRadius: 6,
    lanternRevealRadius: 14,
    spellRevealRadius: 20,
    favoredClassId: 'passeur-ecume',
    favoredEssenceBonus: 1,
    favoredInstantReveal: true,
    activationHint:
      "Allumez la lanterne, lancez [R] ou arrachez la piste à Gwenola du Fanal pour révéler la cache.",
    xpReward: 55,
    essenceYs: 2,
    materialRewards: { sel_iroise: 2, bruyere_crozon: 1 },
    consumableReward: 'huile_lanterne',
    loreEntry: {
      id: 'lore_spectral_cache_chapel',
      title: 'Cache Spectrale de la Chapelle',
      excerpt:
        "Derrière le mur d'ardoise de l'îlot repose le viatique d'un passeur qui refusa d'éteindre son feu la nuit où les flèches d'Ys sombrèrent.",
      region: 'cove',
    },
    seed: 901,
  },
  {
    id: 'cairn_menhir',
    kind: 'fractured_cairn',
    title: 'Cairn Fendu du Cap',
    subtitle: 'Granit fissuré · Promontoire du Menhir',
    zoneId: 'crozon_rade',
    regionId: 'barrow',
    x: crozonEntities.secrets.cairn_menhir.x,
    z: crozonEntities.secrets.cairn_menhir.z,
    interactRadius: 6,
    shatterRadius: 10,
    favoredClassId: 'garde-menhir',
    favoredEssenceBonus: 1,
    favoredInstantReveal: true,
    activationHint:
      'Brisez ce cairn fissuré par une impulsion runique [R] (Onde de Granit) — le Garde-Menhir obtient +1 Essence !',
    xpReward: 55,
    essenceYs: 2,
    materialRewards: { tourbe_noire: 2, sel_iroise: 1 },
    consumableReward: 'cidre_ker_ys',
    loreEntry: {
      id: 'lore_cairn_menhir',
      title: 'Cairn Fendu du Cap',
      excerpt:
        "Les pierres fendues du cap abritaient un creuset d'airain enfoui depuis le temps où la lande répondait aux marées d'Iroise.",
      region: 'barrow',
    },
    seed: 941,
  },
  {
    id: 'secret_stones_crozon',
    kind: 'standing_stones',
    title: 'Triade du Promontoire',
    subtitle: 'Pierres résonantes · Promontoire du Menhir',
    zoneId: 'crozon_rade',
    regionId: 'barrow',
    x: crozonEntities.secrets.secret_stones_crozon.x,
    z: crozonEntities.secrets.secret_stones_crozon.z,
    interactRadius: 6,
    favoredClassId: 'barde-tisseur',
    favoredEssenceBonus: 1,
    favoredInstantReveal: true,
    activationHint:
      'Accordez les trois pierres levées dans l’ordre (Écume → Lande → Menhir) via [E] ou [R].',
    riddleHint:
      '«\u00a0D’abord l’Écume qui monte, puis la Lande qui retient, enfin le Menhir qui scelle.\u00a0»',
    stones: [
      { index: 0, glyphName: 'Glyphe de la Lande', glyphSymbol: '᚛', dx: -4, dz: -2 },
      { index: 1, glyphName: "Glyphe de l'Écume", glyphSymbol: '≈', dx: 4, dz: -2 },
      { index: 2, glyphName: 'Glyphe du Menhir', glyphSymbol: 'ᛏ', dx: 0, dz: 4 },
    ],
    attuneOrder: [1, 0, 2],
    xpReward: 65,
    essenceYs: 2,
    materialRewards: { bruyere_crozon: 2, pommes_ker_ys: 2 },
    consumableReward: 'huile_lanterne',
    loreEntry: {
      id: 'lore_secret_stones_crozon',
      title: 'Triade du Promontoire',
      excerpt:
        "Lorsque les trois stèles chantent dans le bon ordre, un accord sourd parcourt le promontoire et libère l'essence scellée au centre.",
      region: 'barrow',
    },
    seed: 981,
  },

  // ==========================================================================
  // POST-SLICE SECRETS
  // ==========================================================================
  {
    id: 'secret_cache_yeun',
    kind: 'spectral_cache',
    title: 'Offrande du Marais Noir',
    subtitle: 'Post-Slice · Yeun Elez',
    zoneId: 'yeun_elez',
    regionId: 'yeun_elez',
    x: 68,
    z: 84,
    interactRadius: 6,
    lanternRevealRadius: 14,
    spellRevealRadius: 20,
    favoredClassId: 'ombrier-yeun',
    favoredEssenceBonus: 1,
    favoredInstantReveal: true,
    activationHint: 'Révélez le dépôt du Youdig à la Lanterne ou via [R].',
    xpReward: 65,
    essenceYs: 2,
    materialRewards: { tourbe_noire: 3 },
    consumableReward: 'baume_tourbe',
    loreEntry: {
      id: 'lore_secret_cache_yeun',
      title: 'Offrande du Marais Noir',
      excerpt:
        "Près du seuil tourbeux du Yeun Elez, les druides déposaient jadis des fioles d'essence pour apaiser les passeurs sans nom.",
      region: 'yeun_elez',
    },
    seed: 917,
  },
  {
    id: 'cairn_pen_hir',
    kind: 'fractured_cairn',
    title: 'Cairn Écroulé de Pen-Hir',
    subtitle: 'Grès fissuré · Promontoire de Pen-Hir',
    zoneId: 'pen_hir',
    regionId: 'pen_hir',
    x: penHirEntities.secrets.cairn_pen_hir.x,
    z: penHirEntities.secrets.cairn_pen_hir.z,
    interactRadius: 6,
    shatterRadius: 10,
    favoredClassId: 'barde-tisseur',
    favoredEssenceBonus: 1,
    favoredInstantReveal: true,
    activationHint:
      "Brisez ce cairn de grès par [R] (Accord d'Apaisement recommandé : +1 Essence et Voile -12).",
    xpReward: 70,
    essenceYs: 2,
    materialRewards: { sel_iroise: 2, bruyere_crozon: 2 },
    consumableReward: 'sel_iroise',
    loreEntry: {
      id: 'lore_cairn_pen_hir',
      title: 'Cairn Écroulé de Pen-Hir',
      excerpt:
        "Bâti par les guetteurs de falaise au-dessus des Tas de Pois pour abriter leur réserve de sel et de pierres à feu.",
      region: 'pen_hir',
    },
    seed: 949,
  },
  {
    id: 'spectral_cache_pen_hir',
    kind: 'spectral_cache',
    title: 'Cache Spectrale de la Vigie',
    subtitle: 'Piste spectrale · Falaises de Pen-Hir',
    zoneId: 'pen_hir',
    regionId: 'pen_hir',
    x: penHirEntities.secrets.spectral_cache_pen_hir.x,
    z: penHirEntities.secrets.spectral_cache_pen_hir.z,
    interactRadius: 6,
    lanternRevealRadius: 14,
    spellRevealRadius: 20,
    favoredClassId: 'ombrier-yeun',
    favoredEssenceBonus: 1,
    favoredInstantReveal: true,
    activationHint:
      "Révélez cette cache à la Lanterne, via [R] (Voile des Ronces : +1 Essence) ou en arrachant la piste à Nolwenn.",
    xpReward: 75,
    essenceYs: 2,
    materialRewards: { tourbe_noire: 2, sel_iroise: 1 },
    consumableReward: 'baume_tourbe',
    loreEntry: {
      id: 'lore_spectral_cache_pen_hir',
      title: 'Cache Spectrale de la Vigie',
      excerpt:
        "Scellée sous les fougères de l'Iroise par une ancienne guetteuse, cette réserve luit d'un vert pâle dès que la brume s'ouvre.",
      region: 'pen_hir',
    },
    seed: 963,
  },
];

export function getWorldSecretById(id: string): WorldSecretDef | undefined {
  return WORLD_SECRETS.find((secret) => secret.id === id);
}

export function getWorldSecretPosition(secret: Pick<WorldSecretDef, 'x' | 'z'>): Vec2Tuple {
  return { x: secret.x, z: secret.z };
}

export function getStandingStoneWorldPosition(
  secret: StandingStonesSecretDef,
  stoneIndex: 0 | 1 | 2
): Vec2Tuple {
  const stone = secret.stones[stoneIndex];
  return { x: secret.x + stone.dx, z: secret.z + stone.dz };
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

export function getWorldSecretsByZone(zoneId: ZoneId): WorldSecretDef[] {
  return WORLD_SECRETS.filter((secret) => secret.zoneId === zoneId);
}

export function getWorldSecretEssenceReward(
  secret: WorldSecretDef,
  classId: ClassId
): number {
  return secret.essenceYs + (secret.favoredClassId === classId ? secret.favoredEssenceBonus : 0);
}
