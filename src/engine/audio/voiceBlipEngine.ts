// ============================================================================
// PENN-AR-BED — VOICE BLIP & NPC CHARACTER MOTIF ENGINE
// Routed through the dedicated `voices` bus (+ cliffside reverb).
// - Preserves diegetic character motifs (`katell`, `yann`, `ronan`, `sonneur`)
//   and drop-in `registerVoiceClip` / `playVoiceClip` hooks (zero blind 404s).
// - Provides a typed Phase 4 foundation for short Breton NPC voice clips and
//   expressive fallback tonal/formant blips per `NpcId` + `VoiceEmotion`.
// ============================================================================

import type { NpcId } from '../../config/worldContract';
import type { AudioContextBus } from './audioContextBus';

export type CharacterSpeakerId = 'katell' | 'yann' | 'ronan' | 'sonneur';
export type CharacterMotifMood = 'calm' | 'intense' | 'ominous';

export type VoiceEmotion =
  | 'neutral'
  | 'amused'
  | 'stern'
  | 'angry'
  | 'mysterious'
  | 'warm'
  | 'ominous'
  | 'triumphant';

export interface NpcVoiceProfile {
  /** Fundamental pitch center in Hz. */
  baseHz: number;
  /** Formant bandpass center in Hz for non-robotic organic timbre. */
  formantHz: number;
  /** Oscillator timbre family. */
  waveform: OscillatorType;
  /** Subtle breath/noise blend (0..1). */
  breathiness: number;
  /** Default single-blip duration in seconds. */
  durationSec: number;
}

/**
 * Calibrated tonal signatures for every NPC in Crozon, Pen-Hir, and Monts d'Arrée.
 * Used as fallback expressive blips whenever no recorded voice clip is registered.
 */
export const NPC_VOICE_PROFILES: Record<NpcId, NpcVoiceProfile> = {
  yann: { baseHz: 126, formantHz: 520, waveform: 'sawtooth', breathiness: 0.28, durationSec: 0.14 },
  katell: { baseHz: 294, formantHz: 1380, waveform: 'triangle', breathiness: 0.18, durationSec: 0.15 },
  gwenole: { baseHz: 142, formantHz: 610, waveform: 'triangle', breathiness: 0.24, durationSec: 0.13 },
  erwan: { baseHz: 118, formantHz: 480, waveform: 'sawtooth', breathiness: 0.2, durationSec: 0.15 },
  soazig: { baseHz: 330, formantHz: 1520, waveform: 'triangle', breathiness: 0.15, durationSec: 0.12 },
  loic: { baseHz: 165, formantHz: 720, waveform: 'triangle', breathiness: 0.22, durationSec: 0.12 },
  rozenn: { baseHz: 312, formantHz: 1450, waveform: 'sine', breathiness: 0.16, durationSec: 0.13 },
  corentin: { baseHz: 150, formantHz: 660, waveform: 'triangle', breathiness: 0.22, durationSec: 0.14 },
  gwenola: { baseHz: 278, formantHz: 1240, waveform: 'triangle', breathiness: 0.2, durationSec: 0.14 },
  malo: { baseHz: 184, formantHz: 820, waveform: 'sawtooth', breathiness: 0.2, durationSec: 0.11 },
  nolwenn: { baseHz: 262, formantHz: 1160, waveform: 'sine', breathiness: 0.26, durationSec: 0.17 },
  ronan: { baseHz: 196, formantHz: 880, waveform: 'sine', breathiness: 0.14, durationSec: 0.18 },
};

const EMOTION_PITCH_CONTOUR: Record<VoiceEmotion, readonly [number, number]> = {
  neutral: [1.0, 0.97],
  amused: [1.04, 1.18],
  stern: [0.95, 0.86],
  angry: [1.08, 0.82],
  mysterious: [0.96, 1.06],
  warm: [1.0, 1.1],
  ominous: [0.88, 0.78],
  triumphant: [1.06, 1.24],
};

function makeNpcClipKey(npcId: NpcId, emotion: VoiceEmotion): string {
  return `npc:${npcId}:${emotion}`;
}

export class VoiceBlipEngine {
  private readonly bus: AudioContextBus;
  private registeredVoiceClips = new Map<string, string>();
  private voiceBufferCache = new Map<string, AudioBuffer>();
  private voiceFetchInFlight = new Map<string, Promise<AudioBuffer | null>>();

  constructor(bus: AudioContextBus) {
    this.bus = bus;
  }

  /**
   * Registers an optional drop-in voice clip URL (e.g. from public/audio/voices/)
   * so `playVoiceClip(clipId)` never issues blind 404 requests.
   */
  public registerVoiceClip(clipId: string, url: string): void {
    this.registeredVoiceClips.set(clipId, url);
    this.voiceBufferCache.delete(clipId);
  }

  public unregisterVoiceClip(clipId: string): void {
    this.registeredVoiceClips.delete(clipId);
    this.voiceBufferCache.delete(clipId);
  }

  /**
   * Registers a Phase 4 short NPC voice clip / Breton exclamation for a specific NPC & emotion.
   */
  public registerNpcVoiceClip(npcId: NpcId, emotion: VoiceEmotion, url: string): void {
    this.registerVoiceClip(makeNpcClipKey(npcId, emotion), url);
  }

  public unregisterNpcVoiceClip(npcId: NpcId, emotion: VoiceEmotion): void {
    this.unregisterVoiceClip(makeNpcClipKey(npcId, emotion));
  }

  public clearCache(): void {
    this.voiceBufferCache.clear();
  }

  private async decodeClip(clipId: string, url: string): Promise<AudioBuffer | null> {
    const cached = this.voiceBufferCache.get(clipId);
    if (cached) return cached;

    const existing = this.voiceFetchInFlight.get(clipId);
    if (existing) return existing;

    const ctx = this.bus.ensureReady();
    if (!ctx || typeof fetch === 'undefined') return null;

    const promise = (async (): Promise<AudioBuffer | null> => {
      try {
        const resp = await fetch(url);
        if (!resp.ok) return null;
        const arr = await resp.arrayBuffer();
        if (arr.byteLength === 0) return null;
        const buf = await ctx.decodeAudioData(arr.slice(0));
        this.voiceBufferCache.set(clipId, buf);
        return buf;
      } catch {
        return null;
      } finally {
        this.voiceFetchInFlight.delete(clipId);
      }
    })();

    this.voiceFetchInFlight.set(clipId, promise);
    return promise;
  }

  public async preloadVoiceClip(clipId: string): Promise<boolean> {
    const url = this.registeredVoiceClips.get(clipId);
    if (!url) return false;
    const buf = await this.decodeClip(clipId, url);
    return buf !== null;
  }

  /**
   * Optional voice clip playback hook for future Breton/French voice recordings.
   * Returns `false` silently (zero 404s) when no clip is registered for `clipId`.
   */
  public async playVoiceClip(clipId: string): Promise<boolean> {
    const url = this.registeredVoiceClips.get(clipId);
    if (!url) return false;
    const ctx = this.bus.ensureReady();
    const voicesGain = this.bus.getBusGain('voices');
    if (!ctx || !voicesGain) return false;

    try {
      const buf = await this.decodeClip(clipId, url);
      if (!buf) return false;
      const src = ctx.createBufferSource();
      src.buffer = buf;
      const g = ctx.createGain();
      g.gain.value = 0.85;
      src.connect(g);
      g.connect(voicesGain);
      src.start(ctx.currentTime);
      return true;
    } catch {
      return false;
    }
  }

  /**
   * Plays a short expressive NPC voice clip if registered & cached, or falls back to
   * a calibrated non-robotic Breton tonal/formant blip routed through the `voices` bus.
   */
  public playNpcVoiceBlip(npcId: NpcId, emotion: VoiceEmotion = 'neutral'): void {
    const ctx = this.bus.ensureReady();
    const voicesGain = this.bus.getBusGain('voices');
    if (!ctx || !voicesGain) return;

    // 1. Check registered emotion-specific or neutral voice clip
    const candidateKeys =
      emotion === 'neutral'
        ? [makeNpcClipKey(npcId, 'neutral')]
        : [makeNpcClipKey(npcId, emotion), makeNpcClipKey(npcId, 'neutral')];

    for (const key of candidateKeys) {
      const url = this.registeredVoiceClips.get(key);
      if (!url) continue;
      const cached = this.voiceBufferCache.get(key);
      if (cached) {
        const src = ctx.createBufferSource();
        src.buffer = cached;
        src.playbackRate.value = 0.96 + Math.random() * 0.08;
        const g = ctx.createGain();
        g.gain.value = 0.85;
        src.connect(g);
        g.connect(voicesGain);
        src.start(ctx.currentTime);
        return;
      }
      // Lazy-fetch in background without stalling current blip
      void this.decodeClip(key, url);
      break;
    }

    // 2. Fallback expressive tonal + formant blip
    const profile = NPC_VOICE_PROFILES[npcId];
    if (!profile) return;

    const now = ctx.currentTime;
    const [startMult, endMult] = EMOTION_PITCH_CONTOUR[emotion];
    const jitter = 0.96 + Math.random() * 0.08;
    const dur = profile.durationSec;

    const osc = ctx.createOscillator();
    osc.type = profile.waveform;
    osc.frequency.setValueAtTime(profile.baseHz * startMult * jitter, now);
    osc.frequency.exponentialRampToValueAtTime(
      Math.max(40, profile.baseHz * endMult * jitter),
      now + dur
    );

    const formant = ctx.createBiquadFilter();
    formant.type = 'bandpass';
    formant.frequency.setValueAtTime(profile.formantHz * jitter, now);
    formant.Q.value = 2.6;

    const env = ctx.createGain();
    env.gain.setValueAtTime(0.0005, now);
    env.gain.linearRampToValueAtTime(0.11, now + 0.016);
    env.gain.exponentialRampToValueAtTime(0.0005, now + dur);

    osc.connect(formant);
    formant.connect(env);
    env.connect(voicesGain);

    const reverbSend = this.bus.getSfxReverbSend();
    if (reverbSend && (emotion === 'mysterious' || emotion === 'ominous')) {
      env.connect(reverbSend);
    }

    osc.start(now);
    osc.stop(now + dur + 0.03);

    const pinkNoiseBuffer = this.bus.getPinkNoiseBuffer();
    if (pinkNoiseBuffer && profile.breathiness > 0.05) {
      const breath = ctx.createBufferSource();
      breath.buffer = pinkNoiseBuffer;
      const bBp = ctx.createBiquadFilter();
      bBp.type = 'bandpass';
      bBp.frequency.value = profile.formantHz * 0.85;
      bBp.Q.value = 2.8;

      const bGain = ctx.createGain();
      bGain.gain.setValueAtTime(0.0005, now);
      bGain.gain.linearRampToValueAtTime(0.045 * profile.breathiness, now + 0.02);
      bGain.gain.exponentialRampToValueAtTime(0.0005, now + dur * 0.9);

      breath.connect(bBp);
      bBp.connect(bGain);
      bGain.connect(voicesGain);
      breath.start(now, Math.random() * 2.0);
      breath.stop(now + dur + 0.02);
    }
  }

  /**
   * Stylized diegetic character audio motifs (zero robotic TTS):
   * - `katell`: warm Breton harp arpeggio + gentle hearth ember sigh
   * - `yann`: weathered low brass/horn harmonic + salt sea-wind breath grunt
   * - `ronan`: hushed cloister bell chime + soft fifth resonance
   * - `sonneur`: hollow resonant abyssal bronze-bell vocal swell
   */
  public playCharacterMotif(
    speaker: CharacterSpeakerId,
    mood: CharacterMotifMood = 'calm'
  ): void {
    const ctx = this.bus.ensureReady();
    const voicesGain = this.bus.getBusGain('voices');
    const sfxReverbSend = this.bus.getSfxReverbSend();
    const pinkNoiseBuffer = this.bus.getPinkNoiseBuffer();
    if (!ctx || !voicesGain) return;
    const now = ctx.currentTime;

    if (speaker === 'katell') {
      const notes =
        mood === 'ominous'
          ? [329.63, 392.0, 440.0]
          : mood === 'intense'
            ? [392.0, 493.88, 587.33]
            : [293.66, 392.0, 440.0];
      notes.forEach((freq, idx) => {
        const t = now + idx * 0.068;
        const o = ctx.createOscillator();
        o.type = 'triangle';
        o.frequency.setValueAtTime(freq, t);
        const lp = ctx.createBiquadFilter();
        lp.type = 'lowpass';
        lp.frequency.value = mood === 'ominous' ? 1200 : 2100;
        const g = ctx.createGain();
        g.gain.setValueAtTime(0.0005, t);
        g.gain.linearRampToValueAtTime(0.11, t + 0.012);
        g.gain.exponentialRampToValueAtTime(0.0005, t + 0.52);
        o.connect(lp);
        lp.connect(g);
        g.connect(voicesGain);
        if (sfxReverbSend) g.connect(sfxReverbSend);
        o.start(t);
        o.stop(t + 0.56);
      });
      if (pinkNoiseBuffer) {
        const sigh = ctx.createBufferSource();
        sigh.buffer = pinkNoiseBuffer;
        const bp = ctx.createBiquadFilter();
        bp.type = 'bandpass';
        bp.frequency.setValueAtTime(520, now);
        bp.frequency.exponentialRampToValueAtTime(340, now + 0.28);
        bp.Q.value = 2.6;
        const sg = ctx.createGain();
        sg.gain.setValueAtTime(0.0005, now);
        sg.gain.linearRampToValueAtTime(0.055, now + 0.05);
        sg.gain.exponentialRampToValueAtTime(0.0005, now + 0.32);
        sigh.connect(bp);
        bp.connect(sg);
        sg.connect(voicesGain);
        sigh.start(now, 0.2);
        sigh.stop(now + 0.34);
      }
      return;
    }

    if (speaker === 'yann') {
      const baseFreq = mood === 'ominous' ? 110.0 : mood === 'intense' ? 130.81 : 123.47;
      const horn = ctx.createOscillator();
      horn.type = 'sawtooth';
      horn.frequency.setValueAtTime(baseFreq * 1.05, now);
      horn.frequency.exponentialRampToValueAtTime(baseFreq * 0.88, now + 0.26);
      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.setValueAtTime(mood === 'ominous' ? 420 : 580, now);
      lp.Q.value = 2.2;
      const hg = ctx.createGain();
      hg.gain.setValueAtTime(0.0005, now);
      hg.gain.linearRampToValueAtTime(0.14, now + 0.032);
      hg.gain.exponentialRampToValueAtTime(0.0005, now + 0.34);
      horn.connect(lp);
      lp.connect(hg);
      hg.connect(voicesGain);
      if (sfxReverbSend) hg.connect(sfxReverbSend);
      horn.start(now);
      horn.stop(now + 0.38);

      if (pinkNoiseBuffer) {
        const breath = ctx.createBufferSource();
        breath.buffer = pinkNoiseBuffer;
        const bp = ctx.createBiquadFilter();
        bp.type = 'bandpass';
        bp.frequency.setValueAtTime(360, now);
        bp.frequency.exponentialRampToValueAtTime(220, now + 0.22);
        bp.Q.value = 3.1;
        const bg = ctx.createGain();
        bg.gain.setValueAtTime(0.0005, now);
        bg.gain.linearRampToValueAtTime(0.09, now + 0.025);
        bg.gain.exponentialRampToValueAtTime(0.0005, now + 0.26);
        breath.connect(bp);
        bp.connect(bg);
        bg.connect(voicesGain);
        breath.start(now, 0.7);
        breath.stop(now + 0.28);
      }
      return;
    }

    if (speaker === 'ronan') {
      const freqs = mood === 'intense' ? [440.0, 659.25] : [392.0, 587.33];
      freqs.forEach((freq, idx) => {
        const t = now + idx * 0.09;
        const o = ctx.createOscillator();
        o.type = 'sine';
        o.frequency.setValueAtTime(freq, t);
        const g = ctx.createGain();
        g.gain.setValueAtTime(0.0005, t);
        g.gain.linearRampToValueAtTime(0.11, t + 0.02);
        g.gain.exponentialRampToValueAtTime(0.0005, t + 1.05);
        o.connect(g);
        g.connect(voicesGain);
        if (sfxReverbSend) g.connect(sfxReverbSend);
        o.start(t);
        o.stop(t + 1.1);
      });
      return;
    }

    // `sonneur`: hollow resonant bronze-bell vocal swell
    const bellRoot = mood === 'intense' ? 146.83 : 130.81;
    [0.5, 1.0, 1.183, 1.506].forEach((ratio, idx) => {
      const o = ctx.createOscillator();
      o.type = idx === 0 ? 'triangle' : 'sine';
      o.frequency.setValueAtTime(bellRoot * ratio, now);
      o.frequency.exponentialRampToValueAtTime(bellRoot * ratio * 0.96, now + 0.95);
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0005, now);
      g.gain.linearRampToValueAtTime(idx === 0 ? 0.16 : 0.09, now + 0.09);
      g.gain.exponentialRampToValueAtTime(0.0005, now + 1.15);
      o.connect(g);
      g.connect(voicesGain);
      if (sfxReverbSend) g.connect(sfxReverbSend);
      o.start(now);
      o.stop(now + 1.2);
    });
  }
}
