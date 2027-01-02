import crozonEntities from '../../data/world/crozon_rade.entities.json';
import penHirEntities from '../../data/world/pen_hir.entities.json';

// ============================================================================
// PENN-AR-BED V2 — HD-2D & 2.5D PLATE WORLD DATA CONTRACT
// Zero Three.js dependencies. Single source of truth for zones, regions,
// plates, anchors, piers, steles, encounter sites, fast-travel & ambience.
// Coordinates for playable zones are sourced from data/world/*.entities.json.
// ============================================================================

export type WorldRegionId =
  | 'hamlet'
  | 'creek'
  | 'barrow'
  | 'cove'
  | 'open_sea'
  | 'pen_hir'
  | 'yeun_elez'
  | 'brasparts'
  | 'roch_ruz';

export type ZoneId =
  | 'crozon_rade'
  | 'pen_hir'
  | 'yeun_elez'
  | 'brasparts'
  | 'roch_ruz';

export type PlateId =
  | 'yann_tavern'
  | 'cove_boat'
  | 'cliff_menhir'
  | 'ritual_menhir'
  | 'dolmen_combat'
  | 'sea_battle'
  | 'pen_hir_cliffs'
  | 'pen_hir_combat';

export type NpcId =
  | 'yann'
  | 'katell'
  | 'gwenole'
  | 'erwan'
  | 'soazig'
  | 'loic'
  | 'rozenn'
  | 'corentin'
  | 'gwenola'
  | 'malo'
  | 'nolwenn'
  | 'ronan';

export type PierId =
  | 'pier_ker_ys'
  | 'pier_chapel'
  | 'pier_menhir'
  | 'pier_pen_hir'
  | 'pier_tas_pois'
  | (string & {});

export type FastTravelId =
  | 'ker_ys_quay'
  | 'tavern_door'
  | 'chapel_landing'
  | 'menhir_landing'
  | 'pen_hir_landing'
  | 'pen_hir_promontory'
  | 'yeun_elez_cairn'
  | 'brasparts_parvis'
  | 'roch_ruz_summit';

export type LoreSteleId =
  | 'stele_ker_ys_quay'
  | 'stele_chapel_bell'
  | 'stele_menhir_align'
  | 'stele_dolmen_veil'
  | 'stele_pen_hir_gale'
  | 'stele_yeun_youdig'
  | 'stele_brasparts_arch'
  | 'stele_roch_ruz_quartz';

export type EncounterSiteId =
  | 'skirmish_dolmen'
  | 'boss_sonneur'
  | 'sea_guardian'
  | 'pen_hir_sea_ambush'
  | 'pen_hir_wayside_1'
  | 'pen_hir_seal'
  | 'yeun_elez_seal'
  | 'roch_ruz_seal'
  | 'ws_crozon_moor'
  | 'ws_penhir_west_road'
  | 'ws_penhir_cliff_cairn'
  | 'ws_yeun_west_approach'
  | 'ws_yeun_north_approach'
  | 'ws_brasparts_lower_trail'
  | 'ws_brasparts_ridge_stone'
  | 'ws_arree_quartz_dolmen';

/** Compatibility alias for legacy UI components pending Wave 2 migration. */
export type WaysideSiteId = EncounterSiteId;

export type EnemyArchetypeId =
  | 'garde_cairn'
  | 'hurleur_voile'
  | 'lame_brume'
  | 'boss_sonneur_ys'
  | 'spectre_voile'
  | 'ombre_ys';

export type AnchorId =
  | 'spawn_ker_ys'
  | 'tavern_door'
  | 'katell_hearth'
  | 'forge_anvil'
  | 'pier_ker_ys'
  | 'boat_start'
  | 'npc_katell'
  | 'npc_erwan'
  | 'npc_rozenn'
  | 'npc_corentin'
  | 'npc_soazig'
  | 'npc_yann'
  | 'npc_gwenola'
  | 'npc_gwenole'
  | 'npc_loic'
  | 'npc_malo'
  | 'npc_nolwenn'
  | 'npc_ronan'
  | 'stele_ker_ys_quay'
  | 'stele_chapel_bell'
  | 'stele_menhir_align'
  | 'stele_dolmen_veil'
  | 'pier_chapel'
  | 'cove_boat_vista'
  | 'chapel_yann'
  | 'fanal_gwenola'
  | 'spectral_cache_chapel'
  | 'fg_creek_apples'
  | 'fg_chapel_salt'
  | 'fg_chapel_heather'
  | 'pier_menhir'
  | 'cairn_menhir'
  | 'secret_stones_crozon'
  | 'ws_crozon_moor'
  | 'skirmish_dolmen'
  | 'menhir_ritual'
  | 'boss_sonneur'
  | 'cliff_menhir_vista'
  | 'forage_heather_ker_ys'
  | 'forage_apples_ker_ys'
  | 'forage_salt_menhir'
  | 'forage_peat_menhir'
  | 'whirlpool_central'
  | 'fog_bank_east'
  | 'salvage_fog_chest'
  | 'salvage_cove_drift'
  | 'wreck_iroise'
  | 'salvage_east_approach'
  | 'sea_guardian_buoy'
  | 'sea_lane_pen_hir'
  | 'spawn_pen_hir'
  | 'pier_pen_hir'
  | 'boat_start_pen_hir'
  | 'sea_lane_crozon'
  | 'forage_pen_hir_salt'
  | 'pier_tas_pois'
  | 'forage_pen_hir_heather'
  | 'forage_pen_hir_peat'
  | 'cairn_pen_hir'
  | 'spectral_cache_pen_hir'
  | 'stele_pen_hir_gale'
  | 'pen_hir_vista'
  | 'pen_hir_wayside_1'
  | 'pen_hir_seal'
  | 'pen_hir_sea_ambush'
  | 'whirlpool_tas_pois_1'
  | 'whirlpool_tas_pois_2'
  | 'fog_bank_pen_hir'
  | 'salvage_pen_hir_abyss'
  | 'pen_hir_encounter'
  | 'yeun_elez_encounter'
  | 'roch_ruz_encounter'
  | 'brasparts_chapel';

export interface AmbienceProfile {
  hearth: number;
  creek: number;
  coast: number;
  bog: number;
  insideShelter: boolean;
}

export interface WorldAnchorDef {
  id: AnchorId;
  x: number;
  z: number;
  facing?: number;
  label?: string;
}

export interface WorldRegionDef {
  id: WorldRegionId;
  title: string;
  subtitle: string;
  defaultAmbience: AmbienceProfile;
}

export interface ZoneBounds {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
}

export interface ZoneDef {
  id: ZoneId;
  title: string;
  subtitle: string;
  regionId: WorldRegionId;
  playable: boolean;
  lockedReason?: string;
  mapFile: string;
  bounds: ZoneBounds;
  parchmentRect: { u0: number; v0: number; u1: number; v1: number };
  anchors: Partial<Record<AnchorId, WorldAnchorDef>>;
}

export interface EncounterSiteDef {
  id: EncounterSiteId;
  name: string;
  subtitle: string;
  regionId: WorldRegionId;
  zoneId: ZoneId;
  x: number;
  z: number;
  plateId: Extract<PlateId, 'dolmen_combat' | 'sea_battle' | 'pen_hir_combat'>;
  tier: 'wayside' | 'shrine' | 'boss';
  enemies: ReadonlyArray<EnemyArchetypeId>;
  xpReward: number;
  essenceYs: number;
  afflictionId?: 'brulure_sel' | 'froid_marais' | 'carapace_quartz' | 'voile_airain';
  loreExcerpt: string;
  playableInSlice: boolean;
}

export interface LoreSteleDef {
  id: LoreSteleId;
  title: string;
  subtitle: string;
  regionId: WorldRegionId;
  zoneId: ZoneId;
  x: number;
  z: number;
  excerpt: string;
  revealsWeakSpot?: { npcId: NpcId; weakSpotId: string };
  xpReward: number;
}

export interface FastTravelPointDef {
  id: FastTravelId;
  title: string;
  subtitle: string;
  zoneId: ZoneId;
  regionId: WorldRegionId;
  x: number;
  z: number;
  mapU: number;
  mapV: number;
  kind: 'quay' | 'tavern' | 'chapel' | 'menhir' | 'landmark';
  playableInSlice: boolean;
}

interface RawEntityAnchor {
  x: number;
  z: number;
  facing?: number;
  label?: string;
}

function buildZoneAnchors(
  raw: Record<string, RawEntityAnchor>
): Partial<Record<AnchorId, WorldAnchorDef>> {
  const out: Partial<Record<AnchorId, WorldAnchorDef>> = {};
  for (const [id, entry] of Object.entries(raw)) {
    const anchorId = id as AnchorId;
    out[anchorId] = {
      id: anchorId,
      x: entry.x,
      z: entry.z,
      ...(entry.facing !== undefined ? { facing: entry.facing } : {}),
      ...(entry.label !== undefined ? { label: entry.label } : {}),
    };
  }
  return out;
}

export const WORLD_REGIONS: Record<WorldRegionId, WorldRegionDef> = {
  hamlet: {
    id: 'hamlet',
    title: 'Havre de Ker-Ys',
    subtitle: 'Quai des veilleurs, taverne et forge à l’abri du suroît',
    defaultAmbience: { hearth: 0.58, creek: 0.12, coast: 0.42, bog: 0, insideShelter: false },
  },
  creek: {
    id: 'creek',
    title: 'Venelle du Lavoir',
    subtitle: 'Ruisseau d’eau douce descendant vers la grève',
    defaultAmbience: { hearth: 0.18, creek: 0.72, coast: 0.34, bog: 0, insideShelter: false },
  },
  barrow: {
    id: 'barrow',
    title: 'Promontoire du Menhir',
    subtitle: 'Dolmen fendu, cairns anciens et faille cyan d’Ys',
    defaultAmbience: { hearth: 0, creek: 0.08, coast: 0.74, bog: 0.18, insideShelter: false },
  },
  cove: {
    id: 'cove',
    title: 'Îlot de la Chapelle',
    subtitle: 'Fanal éteint, nef de schiste et récifs battus d’écume',
    defaultAmbience: { hearth: 0.06, creek: 0, coast: 0.92, bog: 0, insideShelter: false },
  },
  open_sea: {
    id: 'open_sea',
    title: 'Rade de Crozon',
    subtitle: 'Houle noire d’Iroise, tourbillons et bancs de brume dérivants',
    defaultAmbience: { hearth: 0, creek: 0, coast: 1.0, bog: 0.1, insideShelter: false },
  },
  pen_hir: {
    id: 'pen_hir',
    title: 'Pointe de Pen-Hir',
    subtitle: "Tas de Pois, chenal d'Iroise et falaises hurlantes",
    defaultAmbience: { hearth: 0, creek: 0, coast: 1.15, bog: 0, insideShelter: false },
  },
  yeun_elez: {
    id: 'yeun_elez',
    title: 'Marais du Yeun Elez',
    subtitle: 'Portes noires du Youdig et brume de tourbe (Post-Slice)',
    defaultAmbience: { hearth: 0, creek: 0.05, coast: 0.08, bog: 0.95, insideShelter: false },
  },
  brasparts: {
    id: 'brasparts',
    title: 'Mont Saint-Michel de Brasparts',
    subtitle: 'Dôme sacré et cloche d’airain de Frère Ronan (Post-Slice)',
    defaultAmbience: { hearth: 0.1, creek: 0, coast: 0.35, bog: 0.12, insideShelter: false },
  },
  roch_ruz: {
    id: 'roch_ruz',
    title: "Crêtes de Roc'h Ruz",
    subtitle: "Point culminant de quartzite des Monts d'Arrée (Post-Slice)",
    defaultAmbience: { hearth: 0, creek: 0, coast: 0.3, bog: 0.05, insideShelter: false },
  },
};

export const PLATE_AMBIENCE: Record<PlateId, AmbienceProfile> = {
  yann_tavern: { hearth: 1.0, creek: 0, coast: 0.24, bog: 0, insideShelter: true },
  cove_boat: { hearth: 0.08, creek: 0, coast: 0.95, bog: 0, insideShelter: false },
  cliff_menhir: { hearth: 0, creek: 0, coast: 0.85, bog: 0.12, insideShelter: false },
  ritual_menhir: { hearth: 0, creek: 0, coast: 0.8, bog: 0.3, insideShelter: false },
  dolmen_combat: { hearth: 0, creek: 0, coast: 0.72, bog: 0.28, insideShelter: false },
  sea_battle: { hearth: 0, creek: 0, coast: 1.15, bog: 0.08, insideShelter: false },
  pen_hir_cliffs: { hearth: 0, creek: 0, coast: 1.12, bog: 0.05, insideShelter: false },
  pen_hir_combat: { hearth: 0, creek: 0, coast: 1.18, bog: 0.14, insideShelter: false },
};

export const ZONES: Record<ZoneId, ZoneDef> = {
  crozon_rade: {
    id: 'crozon_rade',
    title: 'Rade de Crozon',
    subtitle: 'Havre de Ker-Ys, Îlot de la Chapelle & Promontoire du Menhir',
    regionId: 'hamlet',
    playable: true,
    mapFile: 'maps/crozon_rade.tmj',
    bounds: { ...crozonEntities.bounds },
    parchmentRect: { u0: 0.26, v0: 0.44, u1: 0.50, v1: 0.68 },
    anchors: buildZoneAnchors(crozonEntities.anchors),
  },
  pen_hir: {
    id: 'pen_hir',
    title: 'Pointe de Pen-Hir',
    subtitle: "Chenal des Tas de Pois — Sceau de l'Iroise",
    regionId: 'pen_hir',
    playable: true,
    mapFile: 'maps/pen_hir.tmj',
    bounds: { ...penHirEntities.bounds },
    parchmentRect: { u0: 0.08, v0: 0.48, u1: 0.24, v1: 0.66 },
    anchors: buildZoneAnchors(penHirEntities.anchors),
  },
  yeun_elez: {
    id: 'yeun_elez',
    title: 'Marais du Yeun Elez',
    subtitle: 'Bouches noires du Youdig — Sceau de la Tourbe',
    regionId: 'yeun_elez',
    playable: false,
    lockedReason: 'Zone post-slice verrouillée derrière le chenal des Monts d’Arrée.',
    mapFile: 'maps/yeun_elez.tmj',
    bounds: { minX: 0, maxX: 160, minZ: 0, maxZ: 160 },
    parchmentRect: { u0: 0.56, v0: 0.46, u1: 0.74, v1: 0.68 },
    anchors: {
      yeun_elez_encounter: { id: 'yeun_elez_encounter', x: 84, z: 88, label: 'Gouffre du Youdig' },
    },
  },
  brasparts: {
    id: 'brasparts',
    title: 'Mont Saint-Michel de Brasparts',
    subtitle: "Dôme sacré de Frère Ronan — Cloche d'Airain",
    regionId: 'brasparts',
    playable: false,
    lockedReason: 'Zone post-slice verrouillée — requiert les trois sceaux du Finistère.',
    mapFile: 'maps/brasparts.tmj',
    bounds: { minX: 0, maxX: 160, minZ: 0, maxZ: 160 },
    parchmentRect: { u0: 0.58, v0: 0.24, u1: 0.76, v1: 0.42 },
    anchors: {
      brasparts_chapel: { id: 'brasparts_chapel', x: 80, z: 60, label: 'Chapelle de Brasparts' },
      npc_ronan: { id: 'npc_ronan', x: 82, z: 64, label: 'Frère Ronan' },
    },
  },
  roch_ruz: {
    id: 'roch_ruz',
    title: "Crêtes de Roc'h Ruz",
    subtitle: 'Quartzite des Arrée — Sceau du Quartz',
    regionId: 'roch_ruz',
    playable: false,
    lockedReason: 'Zone post-slice verrouillée sur les hauteurs orientales.',
    mapFile: 'maps/roch_ruz.tmj',
    bounds: { minX: 0, maxX: 160, minZ: 0, maxZ: 160 },
    parchmentRect: { u0: 0.76, v0: 0.26, u1: 0.94, v1: 0.48 },
    anchors: {
      roch_ruz_encounter: { id: 'roch_ruz_encounter', x: 96, z: 54, label: "Vigie de Roc'h Ruz" },
    },
  },
};

export const ENCOUNTER_SITES: ReadonlyArray<EncounterSiteDef> = [
  {
    id: 'skirmish_dolmen',
    name: 'Escarmouche du Dolmen',
    subtitle: 'Promontoire du Menhir · Avant-garde du Voile',
    regionId: 'barrow',
    zoneId: 'crozon_rade',
    x: crozonEntities.encounters.skirmish_dolmen.x,
    z: crozonEntities.encounters.skirmish_dolmen.z,
    plateId: 'dolmen_combat',
    tier: 'wayside',
    enemies: ['garde_cairn', 'hurleur_voile'],
    xpReward: 95,
    essenceYs: 2,
    afflictionId: 'carapace_quartz',
    loreExcerpt:
      "Sous la table de granit du dolmen, deux sentinelles de pierre et de brume barrent l'accès au grand menhir.",
    playableInSlice: true,
  },
  {
    id: 'boss_sonneur',
    name: "Le Sonneur Englouti d'Ys",
    subtitle: 'Grand Menhir · Gardien du Premier Glas',
    regionId: 'barrow',
    zoneId: 'crozon_rade',
    x: crozonEntities.encounters.boss_sonneur.x,
    z: crozonEntities.encounters.boss_sonneur.z,
    plateId: 'dolmen_combat',
    tier: 'boss',
    enemies: ['boss_sonneur_ys', 'lame_brume'],
    xpReward: 220,
    essenceYs: 5,
    afflictionId: 'voile_airain',
    loreExcerpt:
      "Colosse d'airain vert-de-grisé portant le battant d'une cloche d'Ys. Sa défaite rompt le verrou de la passe vers Pen-Hir.",
    playableInSlice: true,
  },
  {
    id: 'sea_guardian',
    name: "Bouée-Cloche de la Vigie d'Ys",
    subtitle: 'Rade de Crozon · Défi maritime',
    regionId: 'open_sea',
    zoneId: 'crozon_rade',
    x: crozonEntities.encounters.sea_guardian.x,
    z: crozonEntities.encounters.sea_guardian.z,
    plateId: 'sea_battle',
    tier: 'shrine',
    enemies: ['hurleur_voile', 'lame_brume'],
    xpReward: 145,
    essenceYs: 3,
    afflictionId: 'brulure_sel',
    loreExcerpt:
      "Ancrée au nord de la rade, la bouée-cloche sonne toute seule lorsque l'écume bleuit sous les grains d'ouest.",
    playableInSlice: true,
  },
  // Playable Pen-Hir Expansion encounters (unlocked via sea lane after boss_sonneur)
  {
    id: 'pen_hir_sea_ambush',
    name: 'Embuscade des Tas de Pois',
    subtitle: 'Chenal des Tas de Pois · Rencontre maritime',
    regionId: 'open_sea',
    zoneId: 'pen_hir',
    x: penHirEntities.encounters.pen_hir_sea_ambush.x,
    z: penHirEntities.encounters.pen_hir_sea_ambush.z,
    plateId: 'sea_battle',
    tier: 'wayside',
    enemies: ['hurleur_voile', 'lame_brume'],
    xpReward: 130,
    essenceYs: 2,
    afflictionId: 'brulure_sel',
    loreExcerpt:
      "Entre les aiguilles de grès des Tas de Pois, la houle porte deux spectres d'écume à l'affût des barques égarées.",
    playableInSlice: true,
  },
  {
    id: 'pen_hir_wayside_1',
    name: 'Garde du Sentier des Falaises',
    subtitle: 'Pointe de Pen-Hir · Avant-poste du promontoire',
    regionId: 'pen_hir',
    zoneId: 'pen_hir',
    x: penHirEntities.encounters.pen_hir_wayside_1.x,
    z: penHirEntities.encounters.pen_hir_wayside_1.z,
    plateId: 'pen_hir_combat',
    tier: 'wayside',
    enemies: ['garde_cairn', 'lame_brume'],
    xpReward: 145,
    essenceYs: 2,
    afflictionId: 'carapace_quartz',
    loreExcerpt:
      "À mi-pente de la falaise hurlante, une sentinelle de grès et une lame de brume barrent l'accès à la crête.",
    playableInSlice: true,
  },
  {
    id: 'pen_hir_seal',
    name: 'Gardiens de Pen-Hir',
    subtitle: "Pointe de Pen-Hir · Sceau de l'Iroise",
    regionId: 'pen_hir',
    zoneId: 'pen_hir',
    x: penHirEntities.encounters.pen_hir_seal.x,
    z: penHirEntities.encounters.pen_hir_seal.z,
    plateId: 'pen_hir_combat',
    tier: 'shrine',
    enemies: ['garde_cairn', 'hurleur_voile', 'lame_brume'],
    xpReward: 210,
    essenceYs: 4,
    afflictionId: 'carapace_quartz',
    loreExcerpt: "Face aux Tas de Pois, trois sentinelles de sel et de brume verrouillent le premier sceau du Finistère.",
    playableInSlice: true,
  },
  // Post-slice seals & wayside sites (locked behind sea lanes)
  {
    id: 'yeun_elez_seal',
    name: 'Gouffre du Youdig',
    subtitle: 'Yeun Elez · Sceau de la Tourbe',
    regionId: 'yeun_elez',
    zoneId: 'yeun_elez',
    x: 84,
    z: 88,
    plateId: 'dolmen_combat',
    tier: 'shrine',
    enemies: ['hurleur_voile', 'garde_cairn', 'lame_brume'],
    xpReward: 180,
    essenceYs: 4,
    afflictionId: 'froid_marais',
    loreExcerpt: "Au cœur du marais noir, le cercle du Youdig retient la bouche de l'Annwn.",
    playableInSlice: false,
  },
  {
    id: 'roch_ruz_seal',
    name: "Vigie de Roc'h Ruz",
    subtitle: "Monts d'Arrée · Sceau du Quartz",
    regionId: 'roch_ruz',
    zoneId: 'roch_ruz',
    x: 96,
    z: 54,
    plateId: 'dolmen_combat',
    tier: 'shrine',
    enemies: ['garde_cairn', 'lame_brume', 'hurleur_voile'],
    xpReward: 195,
    essenceYs: 4,
    afflictionId: 'carapace_quartz',
    loreExcerpt: "La plus haute vigie de quartzite d'Armorique répond au glas des mers.",
    playableInSlice: false,
  },
  {
    id: 'ws_crozon_moor',
    name: 'Pierre de la Lande',
    subtitle: 'Promontoire du Menhir · Avant-poste',
    regionId: 'barrow',
    zoneId: 'crozon_rade',
    x: crozonEntities.encounters.ws_crozon_moor.x,
    z: crozonEntities.encounters.ws_crozon_moor.z,
    plateId: 'dolmen_combat',
    tier: 'wayside',
    enemies: ['lame_brume', 'hurleur_voile'],
    xpReward: 85,
    essenceYs: 2,
    afflictionId: 'froid_marais',
    loreExcerpt: 'Une borne renversée où s’attardent deux ombres du Voile.',
    playableInSlice: true,
  },
  {
    id: 'ws_penhir_west_road',
    name: 'Chemin de Grès',
    subtitle: 'Pointe de Pen-Hir · Post-Slice',
    regionId: 'pen_hir',
    zoneId: 'pen_hir',
    x: 42,
    z: 82,
    plateId: 'dolmen_combat',
    tier: 'wayside',
    enemies: ['garde_cairn'],
    xpReward: 90,
    essenceYs: 1,
    loreExcerpt: 'Un sentier battu par les embruns où veille une sentinelle de grès.',
    playableInSlice: false,
  },
  {
    id: 'ws_penhir_cliff_cairn',
    name: 'Cairn des Aiguilles',
    subtitle: 'Pointe de Pen-Hir · Post-Slice',
    regionId: 'pen_hir',
    zoneId: 'pen_hir',
    x: 112,
    z: 62,
    plateId: 'dolmen_combat',
    tier: 'wayside',
    enemies: ['hurleur_voile', 'lame_brume'],
    xpReward: 95,
    essenceYs: 1,
    loreExcerpt: 'Amas de pierres blanches surplombant les Tas de Pois.',
    playableInSlice: false,
  },
  {
    id: 'ws_yeun_west_approach',
    name: 'Passerelle Ouest du Yeun',
    subtitle: 'Yeun Elez · Post-Slice',
    regionId: 'yeun_elez',
    zoneId: 'yeun_elez',
    x: 48,
    z: 86,
    plateId: 'dolmen_combat',
    tier: 'wayside',
    enemies: ['hurleur_voile', 'garde_cairn'],
    xpReward: 105,
    essenceYs: 2,
    loreExcerpt: 'Planches noircies par la tourbe bordant l’ouest du marais.',
    playableInSlice: false,
  },
  {
    id: 'ws_yeun_north_approach',
    name: 'Seuil Nord de la Tourbe',
    subtitle: 'Yeun Elez · Post-Slice',
    regionId: 'yeun_elez',
    zoneId: 'yeun_elez',
    x: 82,
    z: 48,
    plateId: 'dolmen_combat',
    tier: 'wayside',
    enemies: ['garde_cairn', 'hurleur_voile', 'lame_brume'],
    xpReward: 115,
    essenceYs: 2,
    loreExcerpt: 'Une chaussée engloutie où résonnent les voix du Youdig.',
    playableInSlice: false,
  },
  {
    id: 'ws_brasparts_lower_trail',
    name: 'Sentier du Bas-Dôme',
    subtitle: 'Brasparts · Post-Slice',
    regionId: 'brasparts',
    zoneId: 'brasparts',
    x: 62,
    z: 96,
    plateId: 'dolmen_combat',
    tier: 'wayside',
    enemies: ['garde_cairn', 'hurleur_voile'],
    xpReward: 105,
    essenceYs: 2,
    loreExcerpt: 'Premier lacet gravissant le versant de Saint-Michel de Brasparts.',
    playableInSlice: false,
  },
  {
    id: 'ws_brasparts_ridge_stone',
    name: 'Crête du Pèlerin',
    subtitle: 'Brasparts · Post-Slice',
    regionId: 'brasparts',
    zoneId: 'brasparts',
    x: 98,
    z: 74,
    plateId: 'dolmen_combat',
    tier: 'wayside',
    enemies: ['lame_brume'],
    xpReward: 100,
    essenceYs: 1,
    loreExcerpt: 'Borne érodée où les pèlerins s’abritaient du vent d’est.',
    playableInSlice: false,
  },
  {
    id: 'ws_arree_quartz_dolmen',
    name: 'Dolmen de Quartzite',
    subtitle: "Roc'h Ruz · Post-Slice",
    regionId: 'roch_ruz',
    zoneId: 'roch_ruz',
    x: 78,
    z: 92,
    plateId: 'dolmen_combat',
    tier: 'wayside',
    enemies: ['garde_cairn', 'lame_brume', 'hurleur_voile'],
    xpReward: 120,
    essenceYs: 2,
    loreExcerpt: 'Table pâle dressée face aux crêtes des Monts d’Arrée.',
    playableInSlice: false,
  },
];

/** Compatibility alias for legacy UI components pending Wave 2 migration. */
export const WAYSIDE_SITES = ENCOUNTER_SITES;

export const LORE_STELES: ReadonlyArray<LoreSteleDef> = [
  {
    id: 'stele_ker_ys_quay',
    title: 'Borne du Quai de Ker-Ys',
    subtitle: 'Havre de Ker-Ys',
    regionId: 'hamlet',
    zoneId: 'crozon_rade',
    x: crozonEntities.steles.stele_ker_ys_quay.x,
    z: crozonEntities.steles.stele_ker_ys_quay.z,
    excerpt:
      "« Qui sort en rade emporte son huile et son sang-froid : ce que la brume donne au large, la grève le reprend au naufrage. »",
    revealsWeakSpot: { npcId: 'katell', weakSpotId: 'cidre_coupe_eau' },
    xpReward: 25,
  },
  {
    id: 'stele_chapel_bell',
    title: 'Stèle de la Cloche Fendue',
    subtitle: 'Îlot de la Chapelle',
    regionId: 'cove',
    zoneId: 'crozon_rade',
    x: crozonEntities.steles.stele_chapel_bell.x,
    z: crozonEntities.steles.stele_chapel_bell.z,
    excerpt:
      "« Tanguy partit par un grain de suroît ; seul revint son aviron noirci d'algues d'Ys. Yann veille toujours la même passe. »",
    revealsWeakSpot: { npcId: 'yann', weakSpotId: 'tanguy_peur_large' },
    xpReward: 30,
  },
  {
    id: 'stele_menhir_align',
    title: 'Inscription des Alignements',
    subtitle: 'Promontoire du Menhir',
    regionId: 'barrow',
    zoneId: 'crozon_rade',
    x: crozonEntities.steles.stele_menhir_align.x,
    z: crozonEntities.steles.stele_menhir_align.z,
    excerpt:
      "« Le bronze d'Ys se brise sous la masse de granit froid — même les forgerons qui le copient y fendent leur enclume. »",
    revealsWeakSpot: { npcId: 'erwan', weakSpotId: 'enclume_fendue' },
    xpReward: 30,
  },
  {
    id: 'stele_dolmen_veil',
    title: 'Table du Voile Salin',
    subtitle: 'Promontoire du Menhir',
    regionId: 'barrow',
    zoneId: 'crozon_rade',
    x: crozonEntities.steles.stele_dolmen_veil.x,
    z: crozonEntities.steles.stele_dolmen_veil.z,
    excerpt:
      "« Crachin, Grain, Glas : trois voiles de l'Annwn. Plus le fanal baisse, plus les cloches du fond s'approchent de la quille. »",
    revealsWeakSpot: { npcId: 'gwenola', weakSpotId: 'fanal_eteint' },
    xpReward: 30,
  },
  {
    id: 'stele_pen_hir_gale',
    title: 'Bornage de Pen-Hir',
    subtitle: "Pointe de Pen-Hir · Falaise d'Iroise",
    regionId: 'pen_hir',
    zoneId: 'pen_hir',
    x: penHirEntities.steles.stele_pen_hir_gale.x,
    z: penHirEntities.steles.stele_pen_hir_gale.z,
    excerpt:
      "« Au-delà des Tas de Pois, nul caboteur de comptoir ne tient le cap sans suer froid — et même la plus fière vigie a déjà hissé le fanion rouge devant une simple baleine. »",
    revealsWeakSpot: { npcId: 'nolwenn', weakSpotId: 'fanion_brise' },
    xpReward: 40,
  },
  {
    id: 'stele_yeun_youdig',
    title: 'Croix du Youdig',
    subtitle: 'Yeun Elez · Post-Slice',
    regionId: 'yeun_elez',
    zoneId: 'yeun_elez',
    x: 80,
    z: 82,
    excerpt: "« Ici boivent les âmes sans barque ; la tourbe noire retient leur sel et leur colère. »",
    xpReward: 35,
  },
  {
    id: 'stele_brasparts_arch',
    title: 'Linteau de Saint-Michel',
    subtitle: 'Brasparts · Post-Slice',
    regionId: 'brasparts',
    zoneId: 'brasparts',
    x: 78,
    z: 58,
    excerpt: "« Lorsque les trois sceaux cèdent, le battant d'airain réveille tout le Finistère. »",
    xpReward: 35,
  },
  {
    id: 'stele_roch_ruz_quartz',
    title: "Aiguille de Roc'h Ruz",
    subtitle: "Roc'h Ruz · Post-Slice",
    regionId: 'roch_ruz',
    zoneId: 'roch_ruz',
    x: 92,
    z: 52,
    excerpt: "« Le vent des crêtes polit le quartz comme la lame polit l'écume d'Iroise. »",
    xpReward: 35,
  },
];

export const FAST_TRAVEL_POINTS: ReadonlyArray<FastTravelPointDef> = [
  {
    id: 'ker_ys_quay',
    title: 'Havre de Ker-Ys',
    subtitle: 'Quai, foyer de Katell et forge',
    zoneId: 'crozon_rade',
    regionId: 'hamlet',
    x: crozonEntities.fastTravel.ker_ys_quay.x,
    z: crozonEntities.fastTravel.ker_ys_quay.z,
    mapU: 0.31,
    mapV: 0.63,
    kind: 'quay',
    playableInSlice: true,
  },
  {
    id: 'tavern_door',
    title: "L'Ancre d'Ys",
    subtitle: 'Taverne de Gwenole & Loïc',
    zoneId: 'crozon_rade',
    regionId: 'hamlet',
    x: crozonEntities.fastTravel.tavern_door.x,
    z: crozonEntities.fastTravel.tavern_door.z,
    mapU: 0.29,
    mapV: 0.61,
    kind: 'tavern',
    playableInSlice: true,
  },
  {
    id: 'chapel_landing',
    title: 'Îlot de la Chapelle',
    subtitle: 'Yann le Veilleur & Gwenola',
    zoneId: 'crozon_rade',
    regionId: 'cove',
    x: crozonEntities.fastTravel.chapel_landing.x,
    z: crozonEntities.fastTravel.chapel_landing.z,
    mapU: 0.43,
    mapV: 0.51,
    kind: 'chapel',
    playableInSlice: true,
  },
  {
    id: 'menhir_landing',
    title: 'Promontoire du Menhir',
    subtitle: 'Dolmen, Cairn & Grand Menhir',
    zoneId: 'crozon_rade',
    regionId: 'barrow',
    x: crozonEntities.fastTravel.menhir_landing.x,
    z: crozonEntities.fastTravel.menhir_landing.z,
    mapU: 0.33,
    mapV: 0.51,
    kind: 'menhir',
    playableInSlice: true,
  },
  {
    id: 'pen_hir_landing',
    title: 'Débarcadère de Pen-Hir',
    subtitle: 'Cale abritée, Malo & passe de Crozon',
    zoneId: 'pen_hir',
    regionId: 'pen_hir',
    x: penHirEntities.fastTravel.pen_hir_landing.x,
    z: penHirEntities.fastTravel.pen_hir_landing.z,
    mapU: 0.2,
    mapV: 0.61,
    kind: 'quay',
    playableInSlice: true,
  },
  {
    id: 'pen_hir_promontory',
    title: 'Promontoire de Pen-Hir',
    subtitle: 'Vigie de Nolwenn, Cairns & Tas de Pois',
    zoneId: 'pen_hir',
    regionId: 'pen_hir',
    x: penHirEntities.fastTravel.pen_hir_promontory.x,
    z: penHirEntities.fastTravel.pen_hir_promontory.z,
    mapU: 0.13,
    mapV: 0.5,
    kind: 'landmark',
    playableInSlice: true,
  },
  {
    id: 'yeun_elez_cairn',
    title: 'Yeun Elez',
    subtitle: 'Zone post-slice verrouillée',
    zoneId: 'yeun_elez',
    regionId: 'yeun_elez',
    x: 84,
    z: 88,
    mapU: 0.65,
    mapV: 0.57,
    kind: 'landmark',
    playableInSlice: false,
  },
  {
    id: 'brasparts_parvis',
    title: 'Brasparts',
    subtitle: 'Zone post-slice verrouillée',
    zoneId: 'brasparts',
    regionId: 'brasparts',
    x: 80,
    z: 60,
    mapU: 0.67,
    mapV: 0.33,
    kind: 'landmark',
    playableInSlice: false,
  },
  {
    id: 'roch_ruz_summit',
    title: "Roc'h Ruz",
    subtitle: 'Zone post-slice verrouillée',
    zoneId: 'roch_ruz',
    regionId: 'roch_ruz',
    x: 96,
    z: 54,
    mapU: 0.85,
    mapV: 0.37,
    kind: 'landmark',
    playableInSlice: false,
  },
];

// ============================================================================
// PURE QUERY HELPERS (ZERO THREE.JS / ZERO DEM)
// ============================================================================

export function getRegionByZone(zoneId: ZoneId): WorldRegionDef {
  const zone = ZONES[zoneId];
  return WORLD_REGIONS[zone ? zone.regionId : 'hamlet'];
}

export function getWorldRegion(
  zoneId: ZoneId,
  x?: number,
  z?: number
): WorldRegionDef {
  if (x === undefined || z === undefined) {
    return getRegionByZone(zoneId);
  }
  if (zoneId === 'pen_hir') {
    // West exposed Tas de Pois channel keeps id 'open_sea' for sea music/discovery while displaying Pen-Hir copy
    if (x <= 96 && z >= 70) {
      return {
        ...WORLD_REGIONS.open_sea,
        title: 'Chenal des Tas de Pois',
        subtitle: "Houle noire d'Iroise, aiguilles de grès et remous de Pen-Hir",
      };
    }
    return WORLD_REGIONS.pen_hir;
  }
  if (zoneId !== 'crozon_rade') {
    return getRegionByZone(zoneId);
  }
  // SW Shore — Havre de Ker-Ys & Venelle du Lavoir
  if (x <= 60 && z >= 92) {
    if (x >= 26 && x <= 44 && z >= 92 && z <= 108) {
      return WORLD_REGIONS.creek;
    }
    return WORLD_REGIONS.hamlet;
  }
  // NW Bluff — Promontoire du Menhir & Dolmen
  if (x <= 66 && z <= 68) {
    return WORLD_REGIONS.barrow;
  }
  // NE Island — Îlot de la Chapelle
  if (x >= 94 && z <= 72) {
    return WORLD_REGIONS.cove;
  }
  return WORLD_REGIONS.open_sea;
}

export function getAnchor(
  zoneId: ZoneId,
  anchorId: AnchorId
): WorldAnchorDef | undefined {
  return ZONES[zoneId]?.anchors[anchorId];
}

export function getEncounterSiteById(
  id: EncounterSiteId | string
): EncounterSiteDef | undefined {
  return ENCOUNTER_SITES.find((site) => site.id === id);
}

export function getPlateAmbience(plateId: PlateId): AmbienceProfile {
  return { ...PLATE_AMBIENCE[plateId] };
}

export function getDefaultAmbienceForRegion(regionId: WorldRegionId): AmbienceProfile {
  return { ...WORLD_REGIONS[regionId].defaultAmbience };
}

export function worldToParchmentUV(
  zoneId: ZoneId,
  x: number,
  z: number
): [number, number] {
  const zone = ZONES[zoneId];
  if (!zone) return [0.5, 0.5];
  const { minX, maxX, minZ, maxZ } = zone.bounds;
  const tx = Math.max(0, Math.min(1, (x - minX) / Math.max(1, maxX - minX)));
  const tz = Math.max(0, Math.min(1, (z - minZ) / Math.max(1, maxZ - minZ)));
  const { u0, v0, u1, v1 } = zone.parchmentRect;
  return [u0 + tx * (u1 - u0), v0 + tz * (v1 - v0)];
}
