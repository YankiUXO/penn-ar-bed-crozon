import type { CombatDomainId, CombatVfxId } from './combatDomains';

// ============================================================================
// SEA BATTLE SHIP ACTIONS (Phase 1.2 — 2.5D Ship Deck Combat)
// Pure config module — zero Zustand, Three.js, or audio dependencies.
// ============================================================================

export type ShipActionId =
  | 'harpon_proue'
  | 'fanal_antivoile'
  | 'manoeuvre_barre'
  | 'joute_pont';

export type ShipActionCooldowns = Record<ShipActionId, number>;

export interface ShipUpgradeFlags {
  oakHull?: boolean;
  stormOars?: boolean;
  prowLantern?: boolean;
  lighthouseLit?: boolean;
}

export interface ShipActionDef {
  id: ShipActionId;
  name: string;
  shortName: string;
  domain: CombatDomainId;
  vfxId: CombatVfxId;
  target: 'single' | 'all' | 'self';
  baseCooldown: number;
  apCost: number;
  baseDamage: number;
  baseBreak: number;
  badgeGlyph: string;
  colorHex: string;
  description: string;
  upgradeHint: string;
}

export const SHIP_ACTIONS: Record<ShipActionId, ShipActionDef> = {
  harpon_proue: {
    id: 'harpon_proue',
    name: 'Harpon de Proue',
    shortName: 'Harpon',
    domain: 'granit',
    vfxId: 'ship_harpon_proue',
    target: 'single',
    baseCooldown: 3,
    apCost: 0,
    baseDamage: 42,
    baseBreak: 72,
    badgeGlyph: '➶',
    colorHex: '#d4a359',
    description:
      'Tir lourd du harpon de proue : forte Brisure à distance et fissure la garde des créatures marines.',
    upgradeHint: 'Renforcé par Coque en Chêne (+30 % dégâts, +28 Brisure, recharge -1 tour).',
  },
  fanal_antivoile: {
    id: 'fanal_antivoile',
    name: 'Fanal Anti-Voile',
    shortName: 'Fanal',
    domain: 'foyer',
    vfxId: 'ship_fanal_antivoile',
    target: 'all',
    baseCooldown: 3,
    apCost: 0,
    baseDamage: 24,
    baseBreak: 30,
    badgeGlyph: '✹',
    colorHex: '#f59e0b',
    description:
      'Projette un rayon purificateur sur les flots : dissipe le brouillard tactique, révèle toutes les faiblesses et brûle les spectres.',
    upgradeHint:
      'Renforcé par Fanal de Proue (+35 % dégâts) et Grand Fanal de Ker-Ys (recharge -1 tour).',
  },
  manoeuvre_barre: {
    id: 'manoeuvre_barre',
    name: 'Manœuvre de Barre',
    shortName: 'Barre',
    domain: 'ecume',
    vfxId: 'ship_manoeuvre_barre',
    target: 'self',
    baseCooldown: 3,
    apCost: 0,
    baseDamage: 0,
    baseBreak: 0,
    badgeGlyph: '⎈',
    colorHex: '#38bdf8',
    description:
      'Vire brusquement dans le creux de la houle : neutralise la prochaine vague ou attaque ennemie et confère un bouclier de bordage.',
    upgradeHint:
      'Renforcé par Avirons de Tempête (recharge -1 tour, +1 PA) et Coque en Chêne (+16 Bouclier).',
  },
  joute_pont: {
    id: 'joute_pont',
    name: 'Joute de Pont',
    shortName: 'Parlementer',
    domain: 'voile',
    vfxId: 'ship_joute_pont',
    target: 'all',
    baseCooldown: 4,
    apCost: 0,
    baseDamage: 0,
    baseBreak: 46,
    badgeGlyph: '◈',
    colorHex: '#a78bfa',
    description:
      'Interpelle un équipage ou un esprit conscient depuis le pont : tente une joute verbale ou inflige Effroi et Brisure de moral.',
    upgradeHint:
      'Renforcé par Grand Fanal de Ker-Ys (+25 % Brisure de moral, recharge -1 tour).',
  },
};

export const SHIP_ACTION_LIST: ReadonlyArray<ShipActionDef> = [
  SHIP_ACTIONS.harpon_proue,
  SHIP_ACTIONS.fanal_antivoile,
  SHIP_ACTIONS.manoeuvre_barre,
  SHIP_ACTIONS.joute_pont,
];

export function createInitialShipCooldowns(): ShipActionCooldowns {
  return {
    harpon_proue: 0,
    fanal_antivoile: 0,
    manoeuvre_barre: 0,
    joute_pont: 0,
  };
}

export interface ShipActionComputedStats {
  damage: number;
  breakPower: number;
  cooldown: number;
  apCost: number;
  shieldGain: number;
  apBonus: number;
  clearsSeaFog: boolean;
  revealsWeaknesses: boolean;
  grantsHelmEvasion: boolean;
  upgradedLabel: string | null;
}

export function getShipActionStats(
  actionId: ShipActionId,
  havreUpgrades?: ShipUpgradeFlags | null
): ShipActionComputedStats {
  const def = SHIP_ACTIONS[actionId];
  const oakHull = Boolean(havreUpgrades?.oakHull);
  const stormOars = Boolean(havreUpgrades?.stormOars);
  const prowLantern = Boolean(havreUpgrades?.prowLantern);
  const lighthouseLit = Boolean(havreUpgrades?.lighthouseLit);

  if (actionId === 'harpon_proue') {
    return {
      damage: oakHull ? Math.round(def.baseDamage * 1.3) : def.baseDamage,
      breakPower: oakHull ? def.baseBreak + 28 : def.baseBreak,
      cooldown: oakHull ? Math.max(1, def.baseCooldown - 1) : def.baseCooldown,
      apCost: def.apCost,
      shieldGain: 0,
      apBonus: 0,
      clearsSeaFog: false,
      revealsWeaknesses: false,
      grantsHelmEvasion: false,
      upgradedLabel: oakHull ? 'Coque en Chêne' : null,
    };
  }

  if (actionId === 'fanal_antivoile') {
    const dmgMult = 1 + (prowLantern ? 0.35 : 0) + (lighthouseLit ? 0.15 : 0);
    return {
      damage: Math.round(def.baseDamage * dmgMult),
      breakPower: def.baseBreak + (prowLantern ? 16 : 0) + (lighthouseLit ? 10 : 0),
      cooldown: lighthouseLit
        ? Math.max(1, def.baseCooldown - 1)
        : def.baseCooldown,
      apCost: def.apCost,
      shieldGain: 0,
      apBonus: 0,
      clearsSeaFog: true,
      revealsWeaknesses: true,
      grantsHelmEvasion: false,
      upgradedLabel:
        prowLantern && lighthouseLit
          ? 'Fanal + Phare'
          : prowLantern
            ? 'Fanal de Proue'
            : lighthouseLit
              ? 'Grand Fanal'
              : null,
    };
  }

  if (actionId === 'manoeuvre_barre') {
    return {
      damage: 0,
      breakPower: 0,
      cooldown: stormOars ? Math.max(1, def.baseCooldown - 1) : def.baseCooldown,
      apCost: def.apCost,
      shieldGain: 18 + (oakHull ? 16 : 0),
      apBonus: stormOars ? 1 : 0,
      clearsSeaFog: false,
      revealsWeaknesses: false,
      grantsHelmEvasion: true,
      upgradedLabel:
        stormOars && oakHull
          ? 'Avirons + Chêne'
          : stormOars
            ? 'Avirons de Tempête'
            : oakHull
              ? 'Coque en Chêne'
              : null,
    };
  }

  // joute_pont
  return {
    damage: 0,
    breakPower: lighthouseLit ? Math.round(def.baseBreak * 1.25) : def.baseBreak,
    cooldown: lighthouseLit ? Math.max(2, def.baseCooldown - 1) : def.baseCooldown,
    apCost: def.apCost,
    shieldGain: 0,
    apBonus: 1,
    clearsSeaFog: false,
    revealsWeaknesses: true,
    grantsHelmEvasion: false,
    upgradedLabel: lighthouseLit ? 'Grand Fanal' : null,
  };
}

const CONSCIOUS_DECK_ARCHETYPES = new Set<string>([
  'hurleur_voile',
  'lame_brume',
  'boss_sonneur_ys',
  'ombre_ys',
  'spectre_voile',
]);

export function isDeckJoustEligible(
  encounterKind: string,
  enemies: ReadonlyArray<{
    alive?: boolean;
    archetypeId?: string;
    isBoss?: boolean;
  }>
): boolean {
  const living = enemies.filter((e) => e.alive !== false);
  if (living.length === 0) return false;
  if (encounterKind === 'sea_guardian') return true;
  return living.some(
    (e) => !e.archetypeId || CONSCIOUS_DECK_ARCHETYPES.has(e.archetypeId)
  );
}
