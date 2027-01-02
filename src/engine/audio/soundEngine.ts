// ============================================================================
// PENN-AR-BED — SOUND ENGINE FACADE (BACKWARDS-COMPATIBLE ENTRYPOINT)
// Delegates audio lifecycle, spatial ambience, SFX synthesis/samples, and
// NPC voice clips/blips to focused sub-engines:
// - `audioContextBus.ts` (AudioContext + master/music/ambient/sfx/voices buses)
// - `ambientBedEngine.ts` (rain, wind, surf, hearth, creek, bog, thunder, birds)
// - `sfxLibrary.ts` (+ `sfxCombat.ts`, `sfxWorld.ts`, `sfxUiRoast.ts`)
// - `voiceBlipEngine.ts` (character motifs, voice clips & Breton voice blips)
// ============================================================================

import type { CombatDomainId } from '../../config/combatSnapshot';
import type { AmbienceProfile, NpcId } from '../../config/worldContract';
import { eventBus } from '../../state/eventBus';
import { useGameStore } from '../../state/gameStore';
import { AmbientBedEngine, type AtmosphereAudioParams } from './ambientBedEngine';
import { type AudioBusId, AudioContextBus } from './audioContextBus';
import { musicEngine } from './musicEngine';
import { type SfxKey, SfxLibrary, type SfxSampleOptions } from './sfxLibrary';
import {
  type CharacterMotifMood,
  type CharacterSpeakerId,
  VoiceBlipEngine,
  type VoiceEmotion,
} from './voiceBlipEngine';

export type {
  AtmosphereAudioParams,
  AudioBusId,
  CharacterMotifMood,
  CharacterSpeakerId,
  SfxKey,
  SfxSampleOptions,
  VoiceEmotion,
};

class SoundEngine {
  public readonly bus: AudioContextBus;
  public readonly ambient: AmbientBedEngine;
  public readonly sfx: SfxLibrary;
  public readonly voices: VoiceBlipEngine;

  private listenersBound = false;

  constructor() {
    this.bus = new AudioContextBus();
    this.ambient = new AmbientBedEngine(this.bus);
    this.sfx = new SfxLibrary(this.bus);
    this.voices = new VoiceBlipEngine(this.bus);

    this.bindEventBus();
    this.bindStoreAndGestures();
  }

  private bindEventBus(): void {
    eventBus.on('RUNE_ACTIVATED', () => {
      this.playMenhirAwaken();
      musicEngine.playMenhirStinger();
    });
    eventBus.on('PERFECT_PARRY', () => this.playPerfectParry());
    eventBus.on('PLAYER_HIT', () => this.playHit());
    eventBus.on('SPELL_CAST', ({ classId }) => this.playSpell(classId));
    eventBus.on('ROW_STROKE', ({ quality }) => this.playOarSplash(quality));
    eventBus.on('WRAITH_BANISHED', () => this.playRuneChime(4, true));
    eventBus.on('OPEN_SEA_UNLOCKED', () => this.playMenhirAwaken());
    eventBus.on('OPEN_SEA_REACHED', () => this.playRuneChime(5, true));
    eventBus.on('BATTLE_STARTED', () => this.bus.setBattleAmbientDuck(true));
    eventBus.on('BATTLE_ENDED', ({ victory }) => {
      this.bus.setBattleAmbientDuck(false);
      if (victory) {
        musicEngine.playVictoryStinger();
      }
    });
    eventBus.on('BATTLE_DODGE', () => this.playDodge());
    eventBus.on('BATTLE_PARRY', ({ counterTriggered }) => {
      if (counterTriggered) this.playSwing(true);
    });
    eventBus.on('BATTLE_QTE_HIT', ({ perfect }) => {
      if (perfect) this.playUiClick();
    });
    eventBus.on('FOOTSTEP', ({ surface, sprint }) => this.playFootstep(surface, sprint));
    eventBus.on('RELIC_GRANTED', () => this.playArcaneDiscovery(true));
    eventBus.on('LORE_STELE_READ', () => this.playArcaneDiscovery(false));
    eventBus.on('REGION_DISCOVERED', () => this.playRegionDiscovered());
    eventBus.on('KATELL_HEALED', () => this.playKatellHeal());
    eventBus.on('BRASPARTS_BELL_RUNG', () => this.playBraspartsSanctuaryBell());
    eventBus.on('RANK_UP', () => this.playRankUpFanfare());
    eventBus.on('CONSUMABLE_USED', ({ id }) => this.playConsumableUse(id));
    eventBus.on('WAYSIDE_PURIFIED', () => this.playWaysidePurified());
    eventBus.on('EXTRACTION_BANKED', () => this.playExtractionChime());
    eventBus.on('SHIPWRECKED', () => this.playHullCrack());
    eventBus.on('ROAST_DUEL_ENDED', ({ result }) =>
      this.playCrowdReaction(result === 'win' ? 'cheer' : 'groan')
    );
  }

  private bindStoreAndGestures(): void {
    if (typeof window === 'undefined' || this.listenersBound) return;
    this.listenersBound = true;

    const initial = useGameStore.getState();
    this.bus.setMasterMuted(initial.audioMuted);
    this.bus.setMasterVolume(initial.sfxVolume);
    this.bus.setBattleAmbientDuck(initial.mode === 'BATTLE_25D');

    useGameStore.subscribe((state, prevState) => {
      if (state.audioMuted !== prevState.audioMuted) {
        this.setMuted(state.audioMuted);
      }
      if (state.sfxVolume !== prevState.sfxVolume) {
        this.setVolume(state.sfxVolume);
      }
      if (state.mode !== prevState.mode) {
        this.bus.setBattleAmbientDuck(state.mode === 'BATTLE_25D');
      }
    });

    this.bus.bindGestureUnlock();
  }

  // ---- Lifecycle & Bus Controls -------------------------------------------

  public init(): void {
    this.bus.init();
  }

  public suspend(): Promise<void> {
    return this.bus.suspend();
  }

  public resume(): Promise<void> {
    return this.bus.resume();
  }

  public setVolume(vol: number): void {
    this.bus.setMasterVolume(vol);
  }

  public setMuted(muted: boolean): void {
    this.bus.setMasterMuted(muted);
  }

  public setBusVolume(bus: AudioBusId, vol: number, rampSec?: number): void {
    this.bus.setBusVolume(bus, vol, rampSec);
  }

  public setBusMuted(bus: AudioBusId, muted: boolean, rampSec?: number): void {
    this.bus.setBusMuted(bus, muted, rampSec);
  }

  // ---- Ambient Soundscape -------------------------------------------------

  public setAmbienceMix(profile: AmbienceProfile): void {
    this.ambient.setAmbienceMix(profile);
  }

  public setAtmosphereAudio(params: AtmosphereAudioParams): void {
    this.ambient.setAtmosphereAudio(params);
  }

  public playDistantThunder(): void {
    this.ambient.playDistantThunder();
  }

  // ---- Combat, Spell & QTE SFX --------------------------------------------

  public playSwing(heavy = false): void {
    this.sfx.playSwing(heavy);
  }

  public playHit(): void {
    this.sfx.playHit();
  }

  public playPerfectParry(): void {
    this.sfx.playPerfectParry();
  }

  public playParryFlashAccent(): void {
    this.sfx.playParryFlashAccent();
  }

  public playHitStopPunch(heavy = false): void {
    this.sfx.playHitStopPunch(heavy);
  }

  public playImpactFrame(tone: 'gold' | 'crimson' | 'cyan' | 'ink' = 'gold'): void {
    this.sfx.playImpactFrame(tone);
  }

  public playDomainImpact(domain: CombatDomainId, heavy = false): void {
    this.sfx.playDomainImpact(domain, heavy);
  }

  public playPostureShift(domain: CombatDomainId): void {
    this.sfx.playPostureShift(domain);
  }

  public playCyanTelegraph(): void {
    this.sfx.playCyanTelegraph();
  }

  public playCyanInterrupt(): void {
    this.sfx.playCyanInterrupt();
  }

  public playElementalReaction(reactionId: string): void {
    this.sfx.playElementalReaction(reactionId);
  }

  public playShipAction(actionId: string): void {
    this.sfx.playShipAction(actionId);
  }

  public playDodge(): void {
    this.sfx.playDodge();
  }

  public playSlowMoImpact(heavy = false): void {
    this.sfx.playSlowMoImpact(heavy);
  }

  public playSpell(classId: string): void {
    this.sfx.playSpell(classId);
  }

  public playSpellCharge(classId: string): void {
    this.sfx.playSpellCharge(classId);
  }

  public playCrimsonTelegraph(): void {
    this.sfx.playCrimsonTelegraph();
  }

  public playFeintStutterCue(): void {
    this.sfx.playFeintStutterCue();
  }

  public playStrikeImpactCue(isCrimson = false): void {
    this.sfx.playStrikeImpactCue(isCrimson);
  }

  public playHeartbeat(): void {
    this.sfx.playHeartbeat();
  }

  // ---- World, Sailing, Ritual, Consumable, Roast & UI SFX -----------------

  public playRuneChime(stepIndex: number, perfect: boolean): void {
    this.sfx.playRuneChime(stepIndex, perfect);
  }

  public playMenhirAwaken(): void {
    this.sfx.playMenhirAwaken();
  }

  public playOarSplash(quality: 'perfect' | 'good' | 'miss'): void {
    this.sfx.playOarSplash(quality);
  }

  public playHullCrack(): void {
    this.sfx.playHullCrack();
  }

  public playFootstep(surface: 'mud' | 'stone' | 'wood', sprint: boolean): void {
    this.sfx.playFootstep(surface, sprint);
  }

  public playArcaneDiscovery(isRelic = false): void {
    this.sfx.playArcaneDiscovery(isRelic);
  }

  public playRegionDiscovered(): void {
    this.sfx.playRegionDiscovered();
  }

  public playKatellHeal(): void {
    this.sfx.playKatellHeal();
  }

  public playBraspartsSanctuaryBell(): void {
    this.sfx.playBraspartsSanctuaryBell();
  }

  public playMutedBellCreak(): void {
    this.sfx.playMutedBellCreak();
  }

  public playConsumableUse(id: string): void {
    this.sfx.playConsumableUse(id);
  }

  public playRankUpFanfare(): void {
    this.sfx.playRankUpFanfare();
  }

  public playWaysidePurified(): void {
    this.sfx.playWaysidePurified();
  }

  public playExtractionChime(): void {
    this.sfx.playExtractionChime();
  }

  public playUiClick(): void {
    this.sfx.playUiClick();
  }

  public playPageTurn(): void {
    this.sfx.playPageTurn();
  }

  public playRoastImpact(kind: 'touche' | 'parade' | 'bide'): void {
    this.sfx.playRoastImpact(kind);
  }

  public playCrowdReaction(kind: 'cheer' | 'groan'): void {
    this.sfx.playCrowdReaction(kind);
  }

  public registerSfxSample(key: SfxKey, url: string, options?: SfxSampleOptions): void {
    this.sfx.registerSampleOverride(key, url, options);
  }

  public unregisterSfxSample(key: SfxKey): void {
    this.sfx.unregisterSampleOverride(key);
  }

  // ---- Voices & Character Motifs ------------------------------------------

  public registerVoiceClip(clipId: string, url: string): void {
    this.voices.registerVoiceClip(clipId, url);
  }

  public playVoiceClip(clipId: string): Promise<boolean> {
    return this.voices.playVoiceClip(clipId);
  }

  public registerNpcVoiceClip(npcId: NpcId, emotion: VoiceEmotion, url: string): void {
    this.voices.registerNpcVoiceClip(npcId, emotion, url);
  }

  public playNpcVoiceBlip(npcId: NpcId, emotion: VoiceEmotion = 'neutral'): void {
    this.voices.playNpcVoiceBlip(npcId, emotion);
  }

  public playCharacterMotif(
    speaker: CharacterSpeakerId,
    mood: CharacterMotifMood = 'calm'
  ): void {
    this.voices.playCharacterMotif(speaker, mood);
  }
}

export const soundEngine = new SoundEngine();
