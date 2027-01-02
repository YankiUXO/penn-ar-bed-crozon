import type { ClassId } from '../config/classes';
import type {
  CombatDomainId,
  CombatVfxId,
  ElementalReactionId,
} from '../config/combatDomains';
import type { PostureId } from '../config/postures';
import type { ShipActionId } from '../config/shipActions';
import type { NpcId, PierId, PlateId } from '../config/worldContract';

export type GameEventMap = {
  RUNE_ACTIVATED: { classId: string; perfectCount: number };
  WRAITHS_SPAWNED: { count: number };
  WRAITH_BANISHED: { wraithId: string; remaining: number };
  ALL_WRAITHS_BANISHED: undefined;
  PERFECT_PARRY: { wraithId: string };
  PLAYER_HIT: { damage: number };
  SPELL_CAST: { classId: string; x: number; y: number; z: number };
  BOAT_BOARDED: undefined;
  BOAT_DOCKED: { pier: PierId };
  ROW_STROKE: { quality: 'perfect' | 'good' | 'miss' };
  TENSION_RESOLVED: { success: boolean; margin: number; intent: string };
  LOGBOOK_UPDATED: { title: string };
  OPEN_SEA_UNLOCKED: { reason: string };
  OPEN_SEA_REACHED: undefined;
  TOAST: { text: string; tone?: 'info' | 'cyan' | 'amber' | 'danger' };
  BATTLE_STARTED: { isStoryEncounter: boolean };
  BATTLE_ENDED: { victory: boolean; isStoryEncounter: boolean };
  BATTLE_RETREATED: { veilPenalty: number; cargoLostPct: number };
  BATTLE_PARRY: { counterTriggered: boolean };
  BATTLE_DODGE: undefined;
  BATTLE_QTE_HIT: { perfect: boolean };
  BATTLE_POSTURE_CHANGED: { postureId: PostureId; classId: ClassId };
  BATTLE_REACTION_TRIGGERED: {
    reactionId: ElementalReactionId;
    label: string;
    targetIndex: number;
  };
  BATTLE_SHIP_ACTION: { actionId: ShipActionId; targetIndex: number };
  BATTLE_DECK_JOUST_REQUESTED: { encounterKind: string; enemyNames: string[] };
  BATTLE_COUNTER_SPELL_INTERRUPTED: { enemyIndex: number; spellName: string };
  BATTLE_VFX_SPAWN: {
    vfxId: CombatVfxId;
    domain: CombatDomainId;
    target: 'hero' | 'enemy0' | 'enemy1' | 'enemy2' | 'all_enemies' | 'stage';
    colorHex?: string;
    intensity?: number;
    label?: string;
  };
  BOSS_PHASE_TWO: undefined;
  RELIC_GRANTED: { relicId: string; name: string };
  LORE_STELE_READ: { steleId: string; title: string };
  BEACON_CUTSCENE_STARTED: undefined;
  FOOTSTEP: { surface: 'mud' | 'stone' | 'wood'; sprint: boolean };
  REGION_DISCOVERED: { regionId: string; title: string; subtitle: string };
  CALVAIRE_DISCOVERED: { id: string; title: string };
  FAST_TRAVEL: { id: string; title: string };
  KATELL_HEALED: undefined;
  BRASPARTS_BELL_RUNG: undefined;
  BOUNTY_ACCEPTED: { bountyId: string; title: string };
  GAME_SAVED: { manual: boolean };
  RANK_UP: { prevRank: number; nextRank: number; title: string };
  CONSUMABLE_USED: { id: string; inBattle: boolean };
  WAYSIDE_PURIFIED: { siteId: string; name: string };
  SCENE_PLATE_ENTERED: { plateId: PlateId };
  ROAST_DUEL_ENDED: { npcId: NpcId; result: 'win' | 'lose' };
  EXTRACTION_BANKED: { essenceBanked: number; cycle: number };
  SHIPWRECKED: { essenceLost: number; cycle: number };
  HAVRE_UPGRADE_PURCHASED: { id: string };
  VEIL_TIER_CHANGED: { tier: 'crachin' | 'grain' | 'glas' };
};

type Listener<T> = (payload: T) => void;

class TypedEventBus {
  private listeners = new Map<keyof GameEventMap, Set<Listener<never>>>();

  on<K extends keyof GameEventMap>(event: K, listener: Listener<GameEventMap[K]>): () => void {
    let set = this.listeners.get(event);
    if (!set) {
      set = new Set();
      this.listeners.set(event, set);
    }
    set.add(listener as Listener<never>);
    return () => {
      this.listeners.get(event)?.delete(listener as Listener<never>);
    };
  }

  emit<K extends keyof GameEventMap>(event: K, payload: GameEventMap[K]): void {
    this.listeners.get(event)?.forEach((fn) => (fn as Listener<GameEventMap[K]>)(payload));
  }
}

export const eventBus = new TypedEventBus();
