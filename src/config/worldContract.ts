// ============================================================================
// PENN-AR-BED V2 — HD-2D & 2.5D PLATE WORLD DATA CONTRACT
// Zero Three.js dependencies. Single source of truth for zones, regions,
// plates, anchors, piers, steles, encounter sites, fast-travel & ambience.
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
  | 'pier_chapel'
  | 'cove_boat_vista'
  | 'chapel_yann'
  | 'fanal_gwenola'
  | 'spectral_cache_chapel'
  | 'pier_menhir'
  | 'cairn_menhir'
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
  | 'sea_guardian_buoy'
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

// ============================================================================
// COMPACT HD-2D COORDINATE SYSTEM FOR `crozon_rade` (40x40 tiles @ 4m = 160m)
// ============================================================================

export const WORLD_TILE_SIZE = 4;
export const WORLD_GRID_SIZE = 40;
export const WORLD_MIN_X = 0;
export const WORLD_MAX_X = 160;
export const WORLD_MIN_Z = 0;
export const WORLD_MAX_Z = 160;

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
    bounds: { minX: 0, maxX: 160, minZ: 0, maxZ: 160 },
    parchmentRect: { u0: 0.26, v0: 0.44, u1: 0.50, v1: 0.68 },
    anchors: {
      // SW Shore — Havre de Ker-Ys
      spawn_ker_ys: { id: 'spawn_ker_ys', x: 34, z: 122, facing: 0.45, label: 'Quai de Ker-Ys' },
      tavern_door: { id: 'tavern_door', x: 24, z: 114, facing: 0.0, label: "Taverne de l'Ancre d'Ys" },
      katell_hearth: { id: 'katell_hearth', x: 40, z: 134, facing: 2.6, label: 'Foyer de Katell' },
      forge_anvil: { id: 'forge_anvil', x: 18, z: 132, facing: 1.8, label: "Forge d'Erwan" },
      pier_ker_ys: { id: 'pier_ker_ys', x: 62, z: 116, facing: -0.7, label: 'Cale de Ker-Ys' },
      boat_start: { id: 'boat_start', x: 70, z: 116, facing: -0.7, label: 'Barque du Veilleur' },
      npc_katell: { id: 'npc_katell', x: 40, z: 134, label: 'Katell la Guérisseuse' },
      npc_erwan: { id: 'npc_erwan', x: 22, z: 133, label: 'Erwan le Marteleur' },
      npc_rozenn: { id: 'npc_rozenn', x: 42, z: 118, label: 'Rozenn la Poissonnière' },
      npc_corentin: { id: 'npc_corentin', x: 52, z: 128, label: 'Corentin le Charpentier' },
      npc_soazig: { id: 'npc_soazig', x: 54, z: 108, label: 'Soazig la Contrebandière' },
      npc_gwenole: { id: 'npc_gwenole', x: 24, z: 114, label: "Gwenole « Sans-Quille »" },
      npc_loic: { id: 'npc_loic', x: 24, z: 114, label: 'Loïc le Sonneur-Ivre' },
      forage_heather_ker_ys: { id: 'forage_heather_ker_ys', x: 14, z: 106, label: 'Bruyère de Ker-Ys' },
      forage_apples_ker_ys: { id: 'forage_apples_ker_ys', x: 28, z: 144, label: 'Pommes de Ker-Ys' },
      // Central Bay — Rade de Crozon
      whirlpool_central: { id: 'whirlpool_central', x: 82, z: 84, label: 'Remous Central du Suroît' },
      fog_bank_east: { id: 'fog_bank_east', x: 118, z: 108, label: 'Banc de Brume Est' },
      salvage_fog_chest: { id: 'salvage_fog_chest', x: 120, z: 110, label: 'Coffre du Banc de Brume' },
      sea_guardian_buoy: { id: 'sea_guardian_buoy', x: 88, z: 62, label: "Bouée-Cloche d'Ys" },
      // NE Island — Îlot de la Chapelle
      pier_chapel: { id: 'pier_chapel', x: 88, z: 48, facing: 2.3, label: 'Débarcadère de la Chapelle' },
      cove_boat_vista: { id: 'cove_boat_vista', x: 104, z: 48, label: 'Vue de la Chapelle' },
      chapel_yann: { id: 'chapel_yann', x: 124, z: 34, label: 'Yann le Veilleur' },
      npc_yann: { id: 'npc_yann', x: 124, z: 34, label: 'Yann le Veilleur' },
      fanal_gwenola: { id: 'fanal_gwenola', x: 138, z: 52, label: 'Gwenola du Fanal' },
      npc_gwenola: { id: 'npc_gwenola', x: 138, z: 52, label: 'Gwenola du Fanal' },
      spectral_cache_chapel: { id: 'spectral_cache_chapel', x: 110, z: 26, label: 'Cache Spectrale de la Chapelle' },
      // NW Bluff — Promontoire du Menhir & Dolmen
      pier_menhir: { id: 'pier_menhir', x: 60, z: 56, facing: -2.4, label: 'Cale du Menhir' },
      forage_salt_menhir: { id: 'forage_salt_menhir', x: 52, z: 58, label: 'Sel du Menhir' },
      forage_peat_menhir: { id: 'forage_peat_menhir', x: 18, z: 48, label: 'Tourbe du Menhir' },
      cliff_menhir_vista: { id: 'cliff_menhir_vista', x: 16, z: 20, label: 'Panorama du Menhir' },
      cairn_menhir: { id: 'cairn_menhir', x: 18, z: 28, label: 'Cairn Fendu du Cap' },
      skirmish_dolmen: { id: 'skirmish_dolmen', x: 42, z: 36, label: 'Escarmouche du Dolmen' },
      menhir_ritual: { id: 'menhir_ritual', x: 28, z: 22, label: 'Grand Menhir Runique' },
      boss_sonneur: { id: 'boss_sonneur', x: 48, z: 22, label: "Sonneur Englouti d'Ys" },
    },
  },
  pen_hir: {
    id: 'pen_hir',
    title: 'Pointe de Pen-Hir',
    subtitle: "Chenal des Tas de Pois — Sceau de l'Iroise",
    regionId: 'pen_hir',
    playable: true,
    mapFile: 'maps/pen_hir.tmj',
    bounds: { minX: 0, maxX: 160, minZ: 0, maxZ: 160 },
    parchmentRect: { u0: 0.08, v0: 0.48, u1: 0.24, v1: 0.66 },
    anchors: {
      // East Sheltered Landing (elev 1–2)
      spawn_pen_hir: { id: 'spawn_pen_hir', x: 122, z: 118, facing: -0.65, label: 'Débarcadère de Pen-Hir' },
      pier_pen_hir: { id: 'pier_pen_hir', x: 102, z: 118, facing: -1.5, label: 'Cale de Pen-Hir' },
      boat_start_pen_hir: { id: 'boat_start_pen_hir', x: 92, z: 118, facing: -1.6, label: "Barque de l'Iroise" },
      sea_lane_crozon: { id: 'sea_lane_crozon', x: 92, z: 138, facing: 1.5, label: 'Passe de Crozon' },
      npc_malo: { id: 'npc_malo', x: 114, z: 126, label: 'Malo le Naufrageur' },
      npc_nolwenn: { id: 'npc_nolwenn', x: 142, z: 106, label: "Nolwenn la Vigie de l'Iroise" },
      forage_pen_hir_salt: { id: 'forage_pen_hir_salt', x: 126, z: 142, label: 'Sel de la Cale de Pen-Hir' },
      // West Exposed Tas de Pois Channel (elev 0 water)
      whirlpool_tas_pois_1: { id: 'whirlpool_tas_pois_1', x: 58, z: 102, label: 'Tourbillon du Tas de Pois Nord' },
      whirlpool_tas_pois_2: { id: 'whirlpool_tas_pois_2', x: 28, z: 126, label: 'Gouffre des Aiguilles' },
      fog_bank_pen_hir: { id: 'fog_bank_pen_hir', x: 64, z: 134, label: 'Brume des Tas de Pois' },
      salvage_pen_hir_abyss: { id: 'salvage_pen_hir_abyss', x: 66, z: 136, label: 'Épave des Abysses de Pen-Hir' },
      pen_hir_sea_ambush: { id: 'pen_hir_sea_ambush', x: 42, z: 86, label: 'Embuscade des Tas de Pois' },
      // North-Central & NW Sheer Promontory (elev 1→4)
      pier_tas_pois: { id: 'pier_tas_pois', x: 74, z: 66, facing: -2.2, label: 'Cale des Tas de Pois' },
      forage_pen_hir_heather: { id: 'forage_pen_hir_heather', x: 90, z: 26, label: 'Bruyère de Pen-Hir' },
      forage_pen_hir_peat: { id: 'forage_pen_hir_peat', x: 58, z: 14, label: 'Tourbe de la Falaise' },
      cairn_pen_hir: { id: 'cairn_pen_hir', x: 30, z: 18, label: 'Cairn Écroulé de Pen-Hir' },
      spectral_cache_pen_hir: { id: 'spectral_cache_pen_hir', x: 82, z: 14, label: 'Cache Spectrale de la Vigie' },
      stele_pen_hir_gale: { id: 'stele_pen_hir_gale', x: 62, z: 26, label: 'Bornage de Pen-Hir' },
      pen_hir_vista: { id: 'pen_hir_vista', x: 30, z: 30, label: 'Panorama des Tas de Pois' },
      pen_hir_wayside_1: { id: 'pen_hir_wayside_1', x: 78, z: 30, label: 'Garde du Sentier des Falaises' },
      pen_hir_seal: { id: 'pen_hir_seal', x: 46, z: 22, label: 'Sceau de Pen-Hir' },
    },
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
    x: 42,
    z: 36,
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
    x: 48,
    z: 22,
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
    x: 88,
    z: 62,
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
    x: 42,
    z: 86,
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
    x: 78,
    z: 30,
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
    x: 46,
    z: 22,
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
    x: 24,
    z: 40,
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
    x: 30,
    z: 118,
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
    x: 120,
    z: 34,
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
    x: 38,
    z: 28,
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
    x: 28,
    z: 36,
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
    x: 62,
    z: 26,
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
    x: 34,
    z: 122,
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
    x: 24,
    z: 114,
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
    x: 104,
    z: 48,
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
    x: 60,
    z: 56,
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
    x: 122,
    z: 118,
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
    x: 46,
    z: 22,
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
