// ============================================================================
// PENN-AR-BED — UNIFIED SFX LIBRARY & PHASE 4 HYBRID SAMPLE-OVERRIDE LAYER
// Routes all combat, world, sailing, QTE, UI, and roast SFX through the `sfx`
// bus. Supports zero-latency drop-in AudioBuffer sample overrides per SFX key
// (falling back seamlessly to procedural synthesis when unregistered/loading).
// ============================================================================

import type { CombatDomainId } from '../../config/combatSnapshot';
import type { AudioContextBus } from './audioContextBus';
import {
  type ImpactFrameTone,
  synthCrimsonTelegraph,
  synthCyanInterrupt,
  synthCyanTelegraph,
  synthDodge,
  synthDomainImpact,
  synthElementalReaction,
  synthFeintStutterCue,
  synthHeartbeat,
  synthHit,
  synthHitStopPunch,
  synthImpactFrame,
  synthParryFlashAccent,
  synthPerfectParry,
  synthPostureShift,
  synthShipAction,
  synthSlowMoImpact,
  synthSpell,
  synthSpellCharge,
  synthStrikeImpactCue,
  synthSwing,
} from './sfxCombat';
import {
  synthConsumableUse,
  synthCrowdReaction,
  synthExtractionChime,
  synthPageTurn,
  synthRankUpFanfare,
  synthRoastImpact,
  synthUiClick,
  synthWaysidePurified,
} from './sfxUiRoast';
import {
  synthArcaneDiscovery,
  synthBraspartsSanctuaryBell,
  synthFootstep,
  synthHullCrack,
  synthKatellHeal,
  synthMenhirAwaken,
  synthMutedBellCreak,
  synthOarSplash,
  synthRegionDiscovered,
  synthRuneChime,
} from './sfxWorld';

export type SfxKey =
  | 'swing'
  | 'swing:light'
  | 'swing:heavy'
  | 'hit'
  | 'perfect_parry'
  | 'parry_flash_accent'
  | 'hit_stop_punch'
  | 'hit_stop_punch:heavy'
  | 'impact_frame'
  | 'impact_frame:gold'
  | 'impact_frame:crimson'
  | 'impact_frame:cyan'
  | 'impact_frame:ink'
  | 'domain_impact'
  | 'domain_impact:granit'
  | 'domain_impact:ecume'
  | 'domain_impact:tempete'
  | 'domain_impact:foyer'
  | 'domain_impact:voile'
  | 'posture_shift'
  | 'cyan_telegraph'
  | 'cyan_interrupt'
  | 'elemental_reaction'
  | 'ship_action'
  | 'dodge'
  | 'slow_mo_impact'
  | 'slow_mo_impact:heavy'
  | 'spell'
  | 'spell_charge'
  | 'crimson_telegraph'
  | 'feint_stutter_cue'
  | 'strike_impact_cue'
  | 'strike_impact_cue:crimson'
  | 'heartbeat'
  | 'rune_chime'
  | 'rune_chime:perfect'
  | 'menhir_awaken'
  | 'oar_splash'
  | 'oar_splash:perfect'
  | 'oar_splash:good'
  | 'oar_splash:miss'
  | 'hull_crack'
  | 'footstep'
  | 'footstep:mud'
  | 'footstep:stone'
  | 'footstep:wood'
  | 'arcane_discovery'
  | 'arcane_discovery:relic'
  | 'region_discovered'
  | 'katell_heal'
  | 'brasparts_sanctuary_bell'
  | 'muted_bell_creak'
  | 'consumable'
  | 'rank_up_fanfare'
  | 'wayside_purified'
  | 'extraction_chime'
  | 'ui_click'
  | 'page_turn'
  | 'roast_impact'
  | 'roast_impact:touche'
  | 'roast_impact:parade'
  | 'roast_impact:bide'
  | 'crowd_reaction'
  | 'crowd_reaction:cheer'
  | 'crowd_reaction:groan'
  | (string & {});

export interface SfxSampleOptions {
  /** Gain multiplier applied when playing the sample (default 0.9). */
  gain?: number;
  /** Random playbackRate variance ±jitter (e.g. 0.08 = ±8%, default 0). */
  pitchJitter?: number;
  /** Send sample into the cliffside convolution reverb bus (default false). */
  reverb?: boolean;
}

interface RegisteredSample {
  url: string;
  options: Required<SfxSampleOptions>;
}

export class SfxLibrary {
  private readonly bus: AudioContextBus;
  private sampleRegistry = new Map<string, RegisteredSample>();
  private sampleCache = new Map<string, AudioBuffer>();
  private sampleInFlight = new Map<string, Promise<AudioBuffer | null>>();

  constructor(bus: AudioContextBus) {
    this.bus = bus;
  }

  /**
   * Registers an audio sample URL to override a procedural SFX key (Phase 4 hybrid audio).
   * Never issues blind 404 requests for unregistered keys.
   */
  public registerSampleOverride(
    key: SfxKey,
    url: string,
    options: SfxSampleOptions = {}
  ): void {
    this.sampleRegistry.set(key, {
      url,
      options: {
        gain: options.gain ?? 0.9,
        pitchJitter: options.pitchJitter ?? 0,
        reverb: options.reverb ?? false,
      },
    });
    this.sampleCache.delete(key);
  }

  public unregisterSampleOverride(key: SfxKey): void {
    this.sampleRegistry.delete(key);
    this.sampleCache.delete(key);
  }

  public hasSampleOverride(key: SfxKey): boolean {
    return this.sampleRegistry.has(key);
  }

  public clearSampleCache(): void {
    this.sampleCache.clear();
  }

  /**
   * Eagerly fetches & decodes a registered sample override into memory.
   */
  public async preloadSample(key: SfxKey): Promise<boolean> {
    const entry = this.sampleRegistry.get(key);
    if (!entry) return false;
    const buf = await this.loadSampleBuffer(key, entry.url);
    return buf !== null;
  }

  private async loadSampleBuffer(key: string, url: string): Promise<AudioBuffer | null> {
    const cached = this.sampleCache.get(key);
    if (cached) return cached;

    const existing = this.sampleInFlight.get(key);
    if (existing) return existing;

    const ctx = this.bus.ensureReady();
    if (!ctx || typeof fetch === 'undefined') return null;

    const promise = (async (): Promise<AudioBuffer | null> => {
      try {
        const resp = await fetch(url);
        if (!resp.ok) return null;
        const arr = await resp.arrayBuffer();
        if (arr.byteLength === 0) return null;
        const decoded = await ctx.decodeAudioData(arr.slice(0));
        this.sampleCache.set(key, decoded);
        return decoded;
      } catch {
        return null;
      } finally {
        this.sampleInFlight.delete(key);
      }
    })();

    this.sampleInFlight.set(key, promise);
    return promise;
  }

  /**
   * Attempts synchronous zero-latency sample playback for the first registered key in `keys`.
   * If registered but not yet decoded, triggers background preload and returns `false` so
   * procedural synthesis covers the first trigger seamlessly.
   */
  private tryPlaySample(keys: readonly string[], gainScale = 1.0): boolean {
    for (const key of keys) {
      const entry = this.sampleRegistry.get(key);
      if (!entry) continue;

      const buffer = this.sampleCache.get(key);
      if (!buffer) {
        void this.loadSampleBuffer(key, entry.url);
        return false;
      }

      const ctx = this.bus.ensureReady();
      const sfxGain = this.bus.getBusGain('sfx');
      if (!ctx || !sfxGain) return false;

      const src = ctx.createBufferSource();
      src.buffer = buffer;
      if (entry.options.pitchJitter > 0) {
        const j = entry.options.pitchJitter;
        src.playbackRate.value = 1 - j + Math.random() * (j * 2);
      }

      const g = ctx.createGain();
      g.gain.value = entry.options.gain * gainScale;

      src.connect(g);
      g.connect(sfxGain);
      if (entry.options.reverb) {
        const reverbSend = this.bus.getSfxReverbSend();
        if (reverbSend) g.connect(reverbSend);
      }
      src.start(ctx.currentTime);
      return true;
    }
    return false;
  }

  // ---- Combat, Spell & QTE SFX --------------------------------------------

  public playSwing(heavy = false): void {
    if (this.tryPlaySample([heavy ? 'swing:heavy' : 'swing:light', 'swing'])) return;
    synthSwing(this.bus, heavy);
  }

  public playHit(): void {
    if (this.tryPlaySample(['hit'])) return;
    synthHit(this.bus);
  }

  public playPerfectParry(): void {
    if (this.tryPlaySample(['perfect_parry'])) return;
    synthPerfectParry(this.bus);
  }

  public playParryFlashAccent(): void {
    if (this.tryPlaySample(['parry_flash_accent'])) return;
    synthParryFlashAccent(this.bus);
  }

  public playHitStopPunch(heavy = false): void {
    if (this.tryPlaySample([heavy ? 'hit_stop_punch:heavy' : 'hit_stop_punch', 'hit_stop_punch'])) {
      return;
    }
    synthHitStopPunch(this.bus, heavy);
  }

  public playImpactFrame(tone: ImpactFrameTone = 'gold'): void {
    if (this.tryPlaySample([`impact_frame:${tone}`, 'impact_frame'])) return;
    synthImpactFrame(this.bus, tone);
  }

  public playDomainImpact(domain: CombatDomainId, heavy = false): void {
    if (
      this.tryPlaySample([
        heavy ? `domain_impact:${domain}:heavy` : `domain_impact:${domain}`,
        `domain_impact:${domain}`,
        'domain_impact',
      ])
    ) {
      return;
    }
    synthDomainImpact(this.bus, domain, heavy);
  }

  public playPostureShift(domain: CombatDomainId): void {
    if (this.tryPlaySample([`posture_shift:${domain}`, 'posture_shift'])) return;
    synthPostureShift(this.bus, domain);
  }

  public playCyanTelegraph(): void {
    if (this.tryPlaySample(['cyan_telegraph'])) return;
    synthCyanTelegraph(this.bus);
  }

  public playCyanInterrupt(): void {
    if (this.tryPlaySample(['cyan_interrupt'])) return;
    synthCyanInterrupt(this.bus);
  }

  public playElementalReaction(reactionId: string): void {
    if (this.tryPlaySample([`elemental_reaction:${reactionId}`, 'elemental_reaction'])) return;
    synthElementalReaction(this.bus, reactionId);
  }

  public playShipAction(actionId: string): void {
    if (this.tryPlaySample([`ship_action:${actionId}`, 'ship_action'])) return;
    synthShipAction(this.bus, actionId);
  }

  public playDodge(): void {
    if (this.tryPlaySample(['dodge'])) return;
    synthDodge(this.bus);
  }

  public playSlowMoImpact(heavy = false): void {
    if (this.tryPlaySample([heavy ? 'slow_mo_impact:heavy' : 'slow_mo_impact', 'slow_mo_impact'])) {
      return;
    }
    synthSlowMoImpact(this.bus, heavy);
  }

  public playSpell(classId: string): void {
    if (this.tryPlaySample([`spell:${classId}`, 'spell'])) return;
    synthSpell(this.bus, classId);
  }

  public playSpellCharge(classId: string): void {
    if (this.tryPlaySample([`spell_charge:${classId}`, 'spell_charge'])) return;
    synthSpellCharge(this.bus, classId);
  }

  public playCrimsonTelegraph(): void {
    if (this.tryPlaySample(['crimson_telegraph'])) return;
    synthCrimsonTelegraph(this.bus);
  }

  public playFeintStutterCue(): void {
    if (this.tryPlaySample(['feint_stutter_cue'])) return;
    synthFeintStutterCue(this.bus);
  }

  public playStrikeImpactCue(isCrimson = false): void {
    if (
      this.tryPlaySample([
        isCrimson ? 'strike_impact_cue:crimson' : 'strike_impact_cue',
        'strike_impact_cue',
      ])
    ) {
      return;
    }
    synthStrikeImpactCue(this.bus, isCrimson);
  }

  public playHeartbeat(): void {
    if (this.tryPlaySample(['heartbeat'])) return;
    synthHeartbeat(this.bus);
  }

  // ---- World, Sailing, Ritual, Consumables, Roast & UI SFX ----------------

  public playRuneChime(stepIndex: number, perfect: boolean): void {
    if (this.tryPlaySample([perfect ? 'rune_chime:perfect' : 'rune_chime', 'rune_chime'])) {
      return;
    }
    synthRuneChime(this.bus, stepIndex, perfect);
  }

  public playMenhirAwaken(): void {
    if (this.tryPlaySample(['menhir_awaken'])) return;
    synthMenhirAwaken(this.bus);
  }

  public playOarSplash(quality: 'perfect' | 'good' | 'miss'): void {
    if (this.tryPlaySample([`oar_splash:${quality}`, 'oar_splash'])) return;
    synthOarSplash(this.bus, quality);
  }

  public playHullCrack(): void {
    if (this.tryPlaySample(['hull_crack'])) return;
    synthHullCrack(this.bus);
  }

  public playFootstep(surface: 'mud' | 'stone' | 'wood', sprint: boolean): void {
    if (
      this.tryPlaySample(
        [`footstep:${surface}:${sprint ? 'sprint' : 'walk'}`, `footstep:${surface}`, 'footstep'],
        sprint ? 1.25 : 1.0
      )
    ) {
      return;
    }
    synthFootstep(this.bus, surface, sprint);
  }

  public playArcaneDiscovery(isRelic = false): void {
    if (
      this.tryPlaySample([
        isRelic ? 'arcane_discovery:relic' : 'arcane_discovery',
        'arcane_discovery',
      ])
    ) {
      return;
    }
    synthArcaneDiscovery(this.bus, isRelic);
  }

  public playRegionDiscovered(): void {
    if (this.tryPlaySample(['region_discovered'])) return;
    synthRegionDiscovered(this.bus);
  }

  public playKatellHeal(): void {
    if (this.tryPlaySample(['katell_heal'])) return;
    synthKatellHeal(this.bus);
  }

  public playBraspartsSanctuaryBell(): void {
    if (this.tryPlaySample(['brasparts_sanctuary_bell'])) return;
    synthBraspartsSanctuaryBell(this.bus);
  }

  public playMutedBellCreak(): void {
    if (this.tryPlaySample(['muted_bell_creak'])) return;
    synthMutedBellCreak(this.bus);
  }

  public playConsumableUse(id: string): void {
    if (this.tryPlaySample([`consumable:${id}`, 'consumable'])) return;
    synthConsumableUse(this.bus, id);
  }

  public playRankUpFanfare(): void {
    if (this.tryPlaySample(['rank_up_fanfare'])) return;
    synthRankUpFanfare(this.bus);
  }

  public playWaysidePurified(): void {
    if (this.tryPlaySample(['wayside_purified'])) return;
    synthWaysidePurified(this.bus);
  }

  public playExtractionChime(): void {
    if (this.tryPlaySample(['extraction_chime'])) return;
    synthExtractionChime(this.bus);
  }

  public playUiClick(): void {
    if (this.tryPlaySample(['ui_click'])) return;
    synthUiClick(this.bus);
  }

  public playPageTurn(): void {
    if (this.tryPlaySample(['page_turn'])) return;
    synthPageTurn(this.bus);
  }

  public playRoastImpact(kind: 'touche' | 'parade' | 'bide'): void {
    if (this.tryPlaySample([`roast_impact:${kind}`, 'roast_impact'])) return;
    synthRoastImpact(this.bus, kind);
  }

  public playCrowdReaction(kind: 'cheer' | 'groan'): void {
    if (this.tryPlaySample([`crowd_reaction:${kind}`, 'crowd_reaction'])) return;
    synthCrowdReaction(this.bus, kind);
  }
}
