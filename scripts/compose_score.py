#!/usr/bin/env python3
"""
PENN-AR-BED : LE VOILE D'YS — V4/V6 Studio Orchestral Composer & Mastering Pipeline
===================================================================================
Generates 6 studio-sampled orchestral MP3 assets using pure-Python Type-1 MIDI
composition + FluidSynth (FluidR3_GM 148 MB acoustic SoundFont) + FFmpeg Gothic
cathedral mastering and sample-exact seamless loop wrapping:

  1. public/audio/theme_exploration.mp3   (64.00s seamless loop, 60 BPM, 4/4, 16 bars)
  2. public/audio/theme_battle.mp3        (57.60s seamless loop, 125 BPM, 3/4, 40 bars)
  3. public/audio/theme_boss_phase2.mp3   (52.17s seamless loop, 138 BPM, 3/4, 40 bars — "Le Glas d'Ys (Phase II)")
  4. public/audio/stinger_parry_counter.mp3 (~2.8s explosive brass/choir/timpani/bell hit)
  5. public/audio/stinger_menhir.mp3        (~4.2s ancient organ/bell/choir awakening)
  6. public/audio/stinger_victory.mp3       (~4.5s tragic Dm -> Picardie D major resolution)

Zero third-party Python packages required (standard library + fluidsynth + ffmpeg).
Temporary .mid/.wav files are built inside a temporary directory and cleaned up
automatically so the repository only contains this script and the final MP3s.
"""

from __future__ import annotations

import argparse
import array
import json
import math
import os
import random
import shutil
import struct
import subprocess
import sys
import tempfile
import wave
from dataclasses import dataclass
from pathlib import Path
from typing import Dict, List, Optional, Sequence, Tuple

# ==============================================================================
# CONFIGURATION & PATHS
# ==============================================================================
SCRIPT_DIR = Path(__file__).resolve().parent
PROJECT_ROOT = SCRIPT_DIR.parent
OUTPUT_DIR = PROJECT_ROOT / "public" / "audio"
SOUNDFONT_PATH = Path("/usr/share/sounds/sf2/FluidR3_GM.sf2")

SAMPLE_RATE = 44100
TPQN = 480  # High-resolution ticks per quarter note for human rubato & CC curves

# MIDI Channel Assignments (FluidR3_GM 0-indexed channels & programs)
CH_CELLO = 0        # Prog 42: Solo Cello
CH_CONTRABASS = 1   # Prog 43: Contrabass (sweet range D1..A2, keys <= 57)
CH_STRINGS = 2      # Prog 48: String Ensemble 1
CH_ORGAN = 3        # Prog 19: Church Organ
CH_CHOIR_AAH = 4    # Prog 52: Choir Aahs
CH_VOICE_OOH = 5    # Prog 53: Voice Oohs
CH_PIANO = 6        # Prog 0:  Acoustic Grand Piano (Yamaha Grand)
CH_HARPSICHORD = 7  # Prog 6:  Harpsichord
CH_HARP = 8         # Prog 46: Orchestral Harp
CH_PERC = 9         # GM Drum Channel — Bank 128 Prog 48: Orchestra Kit (36=Gran Cassa, 59=Orch Crash, 38=Orch Snare)
CH_TIMPANI = 10     # Prog 47: Timpani (melodic kettledrums on Ch 10!)
CH_HORNS = 11       # Prog 60: French Horns
CH_BELLS = 12       # Prog 14: Tubular Bells (Submerged Bell of Ys)
CH_SLOW_STR = 13    # Prog 49: Slow Strings (lush stereo cathedral pad companion)
CH_TREMOLO = 14     # Prog 44: Tremolo Strings (Soulsborne dramatic tension swells)


# ==============================================================================
# PURE-PYTHON TYPE-1 STANDARD MIDI FILE (SMF) WRITER
# ==============================================================================
def encode_vlq(value: int) -> bytes:
    """Encode a non-negative integer as a MIDI Variable-Length Quantity."""
    if value < 0:
        value = 0
    buf = [value & 0x7F]
    value >>= 7
    while value:
        buf.append((value & 0x7F) | 0x80)
        value >>= 7
    buf.reverse()
    return bytes(buf)


def clamp_midi(val: float, lo: int = 0, hi: int = 127) -> int:
    return max(lo, min(hi, int(round(val))))


@dataclass
class MidiEvent:
    tick: int
    priority: int  # 0=NoteOff, 1=Meta/Prog/SetupCC, 2=Expr/Mod/PitchBend/Sustain, 3=NoteOn
    data: bytes


class MidiTrack:
    def __init__(self, name: str, channel: Optional[int] = None) -> None:
        self.name = name
        self.channel = channel
        self.events: List[MidiEvent] = []
        self.add_meta(0, 0x03, name.encode("ascii", errors="replace"), priority=0)

    def add_meta(self, tick: int, meta_type: int, payload: bytes, priority: int = 1) -> None:
        t = max(0, int(round(tick)))
        data = bytes([0xFF, meta_type]) + encode_vlq(len(payload)) + payload
        self.events.append(MidiEvent(t, priority, data))

    def program_change(self, tick: int, program: int, bank_msb: Optional[int] = None) -> None:
        assert self.channel is not None
        t = max(0, int(round(tick)))
        if bank_msb is not None:
            self.cc(t, 0, bank_msb, priority=1)
            self.cc(t, 32, 0, priority=1)
        self.events.append(MidiEvent(t, 1, bytes([0xC0 | self.channel, clamp_midi(program)])))

    def cc(self, tick: int, controller: int, value: int, priority: int = 2) -> None:
        assert self.channel is not None
        t = max(0, int(round(tick)))
        self.events.append(
            MidiEvent(t, priority, bytes([0xB0 | self.channel, clamp_midi(controller), clamp_midi(value)]))
        )

    def pitch_bend(self, tick: int, bend_value: int) -> None:
        """14-bit pitch bend: 8192 = center, 0 = -2 semitones, 16383 = +2 semitones."""
        assert self.channel is not None
        t = max(0, int(round(tick)))
        v = max(0, min(16383, int(round(bend_value))))
        lsb = v & 0x7F
        msb = (v >> 7) & 0x7F
        self.events.append(MidiEvent(t, 2, bytes([0xE0 | self.channel, lsb, msb])))

    def setup_channel(
        self,
        program: int,
        volume: int = 100,
        pan: int = 64,
        reverb: int = 80,
        chorus: int = 10,
        expression: int = 100,
        bank_msb: Optional[int] = None,
    ) -> None:
        self.program_change(0, program, bank_msb=bank_msb)
        self.cc(0, 7, volume, priority=1)       # Channel Volume
        self.cc(0, 10, pan, priority=1)         # Stereo Pan
        self.cc(0, 91, reverb, priority=1)      # Reverb Send
        self.cc(0, 93, chorus, priority=1)      # Chorus Send
        self.cc(0, 11, expression, priority=1)  # Initial Expression
        self.cc(0, 1, 0, priority=1)            # Initial Vibrato/Mod
        self.pitch_bend(0, 8192)                # Center pitch bend

    def note(self, start_tick: int, duration_ticks: int, pitch: int, velocity: int) -> None:
        assert self.channel is not None
        st = max(0, int(round(start_tick)))
        dur = max(12, int(round(duration_ticks)))
        p = clamp_midi(pitch)
        v = clamp_midi(velocity, 1, 127)
        self.events.append(MidiEvent(st, 3, bytes([0x90 | self.channel, p, v])))
        self.events.append(MidiEvent(st + dur, 0, bytes([0x80 | self.channel, p, 0])))

    def expression_arc(
        self,
        start_tick: int,
        end_tick: int,
        start_val: int,
        peak_val: int,
        end_val: int,
        peak_pos: float = 0.45,
        steps: int = 18,
    ) -> None:
        """Write a smooth organic cosine-eased CC11 Expression swell/breathe curve."""
        span = end_tick - start_tick
        if span <= 0 or steps < 2:
            self.cc(start_tick, 11, peak_val)
            return
        last_val = -1
        for i in range(steps + 1):
            frac = i / steps
            tick = int(round(start_tick + span * frac))
            if frac <= peak_pos:
                u = frac / max(1e-6, peak_pos)
                eased = 0.5 - 0.5 * math.cos(math.pi * u)
                val = start_val + (peak_val - start_val) * eased
            else:
                u = (frac - peak_pos) / max(1e-6, 1.0 - peak_pos)
                eased = 0.5 - 0.5 * math.cos(math.pi * u)
                val = peak_val + (end_val - peak_val) * eased
            iv = clamp_midi(val, 8, 127)
            if iv != last_val or i in (0, steps):
                self.cc(tick, 11, iv)
                last_val = iv

    def expression_ramp(
        self, start_tick: int, end_tick: int, start_val: int, end_val: int, steps: int = 12
    ) -> None:
        span = end_tick - start_tick
        if span <= 0 or steps < 2:
            self.cc(start_tick, 11, end_val)
            return
        last_val = -1
        for i in range(steps + 1):
            frac = i / steps
            tick = int(round(start_tick + span * frac))
            eased = 0.5 - 0.5 * math.cos(math.pi * frac)
            iv = clamp_midi(start_val + (end_val - start_val) * eased, 8, 127)
            if iv != last_val or i in (0, steps):
                self.cc(tick, 11, iv)
                last_val = iv

    def vibrato_arc(
        self,
        start_tick: int,
        end_tick: int,
        delay_frac: float = 0.25,
        peak_val: int = 62,
        end_val: int = 12,
        steps: int = 12,
    ) -> None:
        """Delayed acoustic vibrato: pure tone attack -> warm blooming vibrato -> calm release."""
        span = end_tick - start_tick
        if span <= 0:
            return
        self.cc(start_tick, 1, 6)
        bloom_start = int(round(start_tick + span * delay_frac))
        peak_tick = int(round(start_tick + span * min(0.75, delay_frac + 0.38)))
        self.cc(bloom_start, 1, 10)
        for i in range(1, steps + 1):
            frac = i / steps
            tick = int(round(bloom_start + (end_tick - bloom_start) * frac))
            if tick <= peak_tick:
                u = (tick - bloom_start) / max(1, peak_tick - bloom_start)
                val = 10 + (peak_val - 10) * math.sin(u * math.pi * 0.5)
            else:
                u = (tick - peak_tick) / max(1, end_tick - peak_tick)
                val = peak_val + (end_val - peak_val) * (0.5 - 0.5 * math.cos(u * math.pi))
            self.cc(tick, 1, clamp_midi(val, 0, 110))

    def pitch_scoop(
        self, start_tick: int, semitones_offset: float, slide_ticks: int = 110, steps: int = 10
    ) -> None:
        """Expressive cello finger slide from `semitones_offset` smoothly into center pitch."""
        # Default GM pitch bend range is +/- 2 semitones => 4096 units per semitone
        clamped = max(-1.95, min(1.95, semitones_offset))
        start_bend = 8192 + int(round(clamped * 4096))
        for i in range(steps + 1):
            frac = i / steps
            # Fast initial glide settling gently onto target pitch
            eased = 1.0 - (1.0 - frac) ** 2.2
            bend = int(round(start_bend + (8192 - start_bend) * eased))
            self.pitch_bend(start_tick + int(round(slide_ticks * frac)), bend)

    def pedal_cycle(self, start_tick: int, end_tick: int, lift_before: int = 28, press_after: int = 16) -> None:
        """Realistic piano CC64 sustain pedal: clean lift before next bar, re-depress after downbeat."""
        self.cc(max(0, start_tick - 8), 64, 0)
        self.cc(start_tick + press_after, 64, 127)
        self.cc(max(start_tick + press_after + 20, end_tick - lift_before), 64, 0)

    def to_bytes(self, min_end_tick: int = 0) -> bytes:
        # Prevent overlapping identical note-ons on the same pitch by trimming earlier note-offs
        sorted_events = sorted(self.events, key=lambda e: (e.tick, e.priority))
        cleaned: List[MidiEvent] = []
        active_notes: Dict[int, bool] = {}

        for ev in sorted_events:
            status = ev.data[0]
            if (status & 0xF0) == 0x90 and ev.data[2] > 0:
                pitch = ev.data[1]
                if active_notes.get(pitch, False):
                    # Inject immediate note-off before retriggering same pitch
                    cleaned.append(MidiEvent(ev.tick, 0, bytes([0x80 | (status & 0x0F), pitch, 0])))
                active_notes[pitch] = True
                cleaned.append(ev)
            elif (status & 0xF0) == 0x80 or ((status & 0xF0) == 0x90 and ev.data[2] == 0):
                pitch = ev.data[1]
                if active_notes.get(pitch, False):
                    active_notes[pitch] = False
                    cleaned.append(ev)
            else:
                cleaned.append(ev)

        end_tick = max(min_end_tick, cleaned[-1].tick if cleaned else 0)
        # Ensure all hanging notes are released at end_tick
        if self.channel is not None:
            for pitch, is_on in sorted(active_notes.items()):
                if is_on:
                    cleaned.append(MidiEvent(end_tick, 0, bytes([0x80 | self.channel, pitch, 0])))

        cleaned.sort(key=lambda e: (e.tick, e.priority))
        cleaned.append(MidiEvent(end_tick, 99, b"\xFF\x2F\x00"))  # End of Track

        body = bytearray()
        prev_tick = 0
        for ev in cleaned:
            delta = max(0, ev.tick - prev_tick)
            body.extend(encode_vlq(delta))
            body.extend(ev.data)
            prev_tick = ev.tick

        return b"MTrk" + struct.pack(">I", len(body)) + bytes(body)


class MidiFile:
    def __init__(self, bpm: float, numer: int = 4, denom: int = 4, title: str = "Score") -> None:
        self.bpm = bpm
        self.numer = numer
        self.denom = denom
        self.tracks: List[MidiTrack] = []

        # Track 0: Tempo & Time Signature meta-track
        meta = MidiTrack(title)
        us_per_quarter = int(round(60_000_000 / bpm))
        meta.add_meta(0, 0x51, us_per_quarter.to_bytes(3, "big"), priority=0)
        denom_pow = int(round(math.log2(denom)))
        meta.add_meta(0, 0x58, bytes([numer, denom_pow, 24, 8]), priority=0)
        self.tracks.append(meta)

    def add_track(self, track: MidiTrack) -> MidiTrack:
        self.tracks.append(track)
        return track

    def write(self, path: Path, min_end_tick: int = 0) -> None:
        header = b"MThd" + struct.pack(">IHHH", 6, 1, len(self.tracks), TPQN)
        with open(path, "wb") as f:
            f.write(header)
            for trk in self.tracks:
                f.write(trk.to_bytes(min_end_tick=min_end_tick))


def setup_orchestra_tracks(
    midi: MidiFile,
    mix: Dict[str, Tuple[int, int, int, int]],
) -> Dict[str, MidiTrack]:
    """
    Create and configure all studio orchestral MIDI tracks.
    `mix[key] = (volume, pan, reverb_send, chorus_send)`
    """
    specs = [
        ("cello", CH_CELLO, 42, None),
        ("contrabass", CH_CONTRABASS, 43, None),
        ("strings", CH_STRINGS, 48, None),
        ("organ", CH_ORGAN, 19, None),
        ("choir_aah", CH_CHOIR_AAH, 52, None),
        ("voice_ooh", CH_VOICE_OOH, 53, None),
        ("piano", CH_PIANO, 0, None),
        ("harpsichord", CH_HARPSICHORD, 6, None),
        ("harp", CH_HARP, 46, None),
        ("perc", CH_PERC, 48, None),       # Bank 128 Prog 48 = FluidR3_GM Orchestra Kit!
        ("timpani", CH_TIMPANI, 47, None),
        ("horns", CH_HORNS, 60, None),
        ("bells", CH_BELLS, 14, None),
        ("slow_str", CH_SLOW_STR, 49, None),
        ("tremolo", CH_TREMOLO, 44, None),
    ]
    tracks: Dict[str, MidiTrack] = {}
    for key, ch, prog, bank in specs:
        vol, pan, rev, cho = mix.get(key, (90, 64, 80, 10))
        trk = midi.add_track(MidiTrack(key, ch))
        trk.setup_channel(program=prog, volume=vol, pan=pan, reverb=rev, chorus=cho, bank_msb=bank)
        tracks[key] = trk
    return tracks


def rolled_chord(
    trk: MidiTrack,
    start_tick: int,
    duration_ticks: int,
    notes: Sequence[int],
    base_vel: int,
    rng: random.Random,
    roll_step: int = 10,
    vel_tilt: float = 1.5,
    jitter: int = 5,
) -> None:
    """Humanize a chord with natural rolling spread and gentle finger velocity contour."""
    for idx, pitch in enumerate(notes):
        t = start_tick + idx * roll_step + rng.randint(-jitter, jitter)
        v = base_vel + int(round((idx - len(notes) * 0.5) * vel_tilt)) + rng.randint(-4, 4)
        trk.note(max(0, t), max(30, duration_ticks - idx * (roll_step // 2)), pitch, clamp_midi(v, 22, 118))


# ==============================================================================
# PIECE 1: THEME EXPLORATION — "Lamentation de Penn-ar-Bed"
# 60 BPM, 4/4, 16 bars = 64.000 seconds exact seamless loop
# Key: D Phrygian / D Harmonic Minor (Firelink Shrine / Maiden Astraea mood)
# ==============================================================================
def compose_exploration(midi_path: Path) -> float:
    bpm = 60.0
    bars_per_cycle = 16
    beats_per_bar = 4
    bar_ticks = beats_per_bar * TPQN  # 1920 ticks = 4.000s at 60 BPM
    cycle_ticks = bars_per_cycle * bar_ticks  # 30720 ticks = 64.000s exact!
    loop_duration = bars_per_cycle * beats_per_bar * (60.0 / bpm)  # 64.000s

    midi = MidiFile(bpm=bpm, numer=4, denom=4, title="Lamentation de Penn-ar-Bed")
    # Balanced, warm, spacious acoustic cathedral mix (vol, pan, reverb, chorus)
    mix = {
        "cello":       (112, 68,  88,  8),
        "contrabass":  (98,  66,  52,  4),
        "strings":     (76,  52,  94, 18),
        "slow_str":    (74,  76, 102, 22),
        "organ":       (78,  64, 108, 12),
        "choir_aah":   (82,  74, 110, 16),
        "voice_ooh":   (86,  54, 112, 18),
        "piano":       (86,  48,  84,  0),
        "harpsichord": (56,  86,  72,  0),
        "harp":        (88,  38,  92,  0),
        "perc":        (50,  64,  90,  0),
        "timpani":     (64,  58,  78,  0),
        "horns":       (86,  44,  96,  6),
        "bells":       (82,  88, 120,  0),
        "tremolo":     (46,  64,  96, 10),
    }
    t = setup_orchestra_tracks(midi, mix)

    # 16-bar harmonic table:
    # Dm -> Eb/D -> Gm/D -> A7b9 -> Bbmaj7 -> Gm9 -> Eø7 -> A7 ->
    # Dm -> C/E  -> F    -> Gm   -> Bb     -> A7sus4 -> A7 -> Dm
    chords = [
        # Bar 0: Dm
        {"bass": 38, "sub": 26, "organ": [38, 45, 50, 53], "str": [50, 57, 62, 65],
         "ooh": [50, 57, 62], "aah": [], "piano": [50, 57, 62, 65, 69],
         "harp": [50, 57, 62, 65, 69, 74, 69, 65], "hpsi": [62, 65, 69, 65]},
        # Bar 1: Eb/D (Phrygian b2 tear over D pedal)
        {"bass": 38, "sub": 26, "organ": [38, 46, 51, 55], "str": [51, 55, 58, 63],
         "ooh": [51, 55, 58], "aah": [], "piano": [51, 58, 63, 67, 70],
         "harp": [51, 58, 63, 67, 70, 75, 70, 67], "hpsi": [63, 67, 70, 67]},
        # Bar 2: Gm/D
        {"bass": 38, "sub": 26, "organ": [38, 43, 50, 55], "str": [50, 55, 58, 62],
         "ooh": [50, 55, 58], "aah": [], "piano": [43, 50, 58, 62, 67],
         "harp": [50, 55, 58, 62, 67, 70, 67, 62], "hpsi": [62, 67, 70, 67]},
        # Bar 3: A7b9 (liturgical sigh)
        {"bass": 33, "sub": 33, "organ": [33, 45, 52, 55, 58], "str": [49, 55, 58, 64],
         "ooh": [49, 55, 58], "aah": [55, 58, 61], "piano": [45, 52, 55, 61, 64],
         "harp": [45, 52, 55, 61, 64, 70, 67, 64], "hpsi": [61, 64, 67, 70]},
        # Bar 4: Bbmaj7 (fragile sunlit memory of drowned Ys)
        {"bass": 34, "sub": 34, "organ": [34, 46, 53, 57], "str": [50, 53, 57, 62],
         "ooh": [50, 53, 57], "aah": [53, 57, 62], "piano": [46, 53, 57, 62, 65],
         "harp": [46, 53, 57, 62, 65, 69, 65, 62], "hpsi": [62, 65, 69, 65]},
        # Bar 5: Gm9
        {"bass": 31, "sub": 31, "organ": [31, 43, 50, 53, 58], "str": [50, 53, 57, 58],
         "ooh": [50, 53, 58], "aah": [], "piano": [43, 50, 57, 58, 62],
         "harp": [43, 50, 53, 57, 58, 62, 67, 62], "hpsi": [58, 62, 65, 69]},
        # Bar 6: Eø7 (half-diminished Breton grief)
        {"bass": 40, "sub": 28, "organ": [40, 46, 52, 55], "str": [50, 52, 55, 58],
         "ooh": [50, 55, 58], "aah": [52, 58, 62], "piano": [40, 46, 52, 55, 62],
         "harp": [40, 46, 52, 55, 58, 62, 67, 62], "hpsi": [58, 62, 64, 67]},
        # Bar 7: A7 (solemn breath)
        {"bass": 33, "sub": 33, "organ": [33, 45, 52, 55, 61], "str": [49, 52, 55, 61],
         "ooh": [49, 52, 55], "aah": [52, 55, 61], "piano": [45, 52, 55, 61, 64],
         "harp": [45, 52, 55, 61, 64, 67, 64, 61], "hpsi": [61, 64, 67, 64]},
        # Bar 8: Dm (Stanza 2 — Second Toll of Bell of Ys, deeper choir!)
        {"bass": 38, "sub": 26, "organ": [38, 45, 50, 53, 57], "str": [50, 53, 57, 62],
         "ooh": [50, 57, 62], "aah": [53, 57, 62, 65], "piano": [50, 57, 62, 65, 69],
         "harp": [50, 57, 62, 65, 69, 74, 69, 65], "hpsi": [62, 65, 69, 74]},
        # Bar 9: C/E (wistful sea-cliff modal light)
        {"bass": 40, "sub": 28, "organ": [40, 48, 52, 55], "str": [48, 52, 55, 60],
         "ooh": [48, 55, 60], "aah": [52, 55, 60, 64], "piano": [40, 48, 55, 60, 64],
         "harp": [48, 52, 55, 60, 64, 67, 64, 60], "hpsi": [60, 64, 67, 72]},
        # Bar 10: F (noble tragic grandeur — French Horns swell!)
        {"bass": 41, "sub": 29, "organ": [41, 48, 53, 57, 60], "str": [53, 57, 60, 65],
         "ooh": [53, 57, 60], "aah": [53, 57, 60, 65], "piano": [41, 48, 53, 57, 65],
         "harp": [41, 48, 53, 57, 60, 65, 69, 65], "hpsi": [60, 65, 69, 65]},
        # Bar 11: Gm (storm clouds return)
        {"bass": 43, "sub": 31, "organ": [43, 50, 55, 58], "str": [50, 55, 58, 62],
         "ooh": [50, 55, 58], "aah": [55, 58, 62, 67], "piano": [43, 50, 55, 58, 67],
         "harp": [43, 50, 55, 58, 62, 67, 70, 67], "hpsi": [62, 67, 70, 67]},
        # Bar 12: Bb (emotional climax!)
        {"bass": 34, "sub": 34, "organ": [34, 46, 53, 58, 62], "str": [50, 53, 58, 65],
         "ooh": [50, 53, 58], "aah": [58, 62, 65, 70], "piano": [46, 53, 58, 62, 69],
         "harp": [46, 53, 58, 62, 65, 70, 74, 70], "hpsi": [62, 65, 70, 74]},
        # Bar 13: A7sus4 (suspended cathedral grief)
        {"bass": 33, "sub": 33, "organ": [33, 45, 50, 55, 57], "str": [50, 52, 55, 62],
         "ooh": [50, 55, 57], "aah": [55, 57, 62, 67], "piano": [45, 50, 55, 62, 64],
         "harp": [45, 50, 55, 57, 62, 64, 67, 64], "hpsi": [62, 64, 67, 64]},
        # Bar 14: A7 (aching resolution D -> C#)
        {"bass": 33, "sub": 33, "organ": [33, 45, 52, 55, 61], "str": [49, 52, 55, 61],
         "ooh": [49, 52, 55], "aah": [55, 57, 61, 64], "piano": [45, 52, 55, 61, 64],
         "harp": [45, 52, 55, 61, 64, 67, 64, 61], "hpsi": [61, 64, 67, 61]},
        # Bar 15: Dm (dissolving tenderly into mist, preparing Bar 0)
        {"bass": 38, "sub": 26, "organ": [38, 45, 50, 53], "str": [50, 53, 57, 62],
         "ooh": [50, 53, 57], "aah": [50, 53, 57], "piano": [50, 57, 62, 65],
         "harp": [50, 57, 62, 65, 69, 65, 62, 57], "hpsi": []},
    ]

    # Solo Tragic Cello "Gwerz" melody across 16 bars:
    # (beat_offset_from_cycle_start, duration_beats, midi_pitch, velocity, scoop_semitones, vibrato_peak)
    cello_melody: List[Tuple[float, float, int, int, float, int]] = [
        # Bars 0-3 (Dm -> Eb/D -> Gm/D -> A7b9): sparse aching Phrygian lament
        (1.0,  2.8, 50, 74, -0.5, 48),   # D3 (enters after the Bell of Ys tolls)
        (4.0,  1.5, 55, 78, -1.0, 52),   # G3 over Eb/D
        (5.5,  1.5, 58, 82, -0.8, 58),   # Bb3
        (7.0,  1.0, 55, 72,  0.0, 32),   # G3
        (8.0,  2.5, 58, 80, -0.5, 58),   # Bb3 over Gm/D
        (10.5, 1.3, 57, 74,  0.5, 44),   # A3
        (12.0, 1.5, 55, 78,  0.0, 52),   # G3 over A7b9
        (13.5, 2.0, 52, 68,  0.5, 44),   # E3 sigh (breathes on beat 3.5..4)

        # Bars 4-7 (Bbmaj7 -> Gm9 -> Eø7 -> A7): tender rising warmth then descent
        (16.0, 2.5, 57, 84, -1.0, 62),   # A3 over Bbmaj7 (maj7 yearning!)
        (18.5, 1.4, 62, 86, -0.8, 56),   # D4
        (20.0, 2.0, 58, 80,  0.5, 58),   # Bb3 over Gm9
        (22.0, 1.8, 57, 74,  0.0, 48),   # A3
        (24.0, 2.2, 55, 78,  0.5, 56),   # G3 over Eø7
        (26.2, 1.6, 52, 72,  0.0, 46),   # E3
        (28.0, 1.6, 55, 76, -0.5, 50),   # G3 over A7
        (29.6, 2.0, 49, 68,  0.8, 46),   # C#3 weeping suspension!

        # Bars 8-11 (Dm -> C/E -> F -> Gm): higher poignant stanza 2
        (32.5, 2.5, 57, 84, -1.0, 60),   # A3 over Dm
        (35.0, 1.0, 60, 80,  0.0, 40),   # C4 passing
        (36.0, 2.5, 64, 88, -1.0, 66),   # E4 over C/E (luminous cliff-top breeze!)
        (38.5, 1.4, 62, 82,  0.5, 50),   # D4
        (40.0, 2.5, 60, 86,  0.0, 62),   # C4 over F
        (42.5, 1.4, 57, 78,  0.0, 48),   # A3
        (44.0, 2.4, 58, 84, -0.5, 60),   # Bb3 over Gm
        (46.4, 1.5, 62, 86, -0.8, 54),   # D4 climbing toward climax!

        # Bars 12-15 (Bb -> A7sus4 -> A7 -> Dm): heartbreaking climax -> mist
        (48.0, 1.5, 65, 92, -1.0, 68),   # F4 PEAK over Bb!
        (49.5, 1.0, 67, 94, -0.5, 66),   # G4!
        (50.5, 1.5, 65, 88,  0.5, 64),   # F4
        (52.0, 2.5, 62, 86,  0.5, 64),   # D4 suspended over A7sus4!
        (54.5, 1.4, 64, 80,  0.0, 48),   # E4
        (56.0, 2.2, 61, 82,  0.6, 62),   # C#4 resolving over A7!
        (58.2, 1.6, 57, 72,  0.0, 46),   # A3
        (60.0, 3.0, 50, 66,  0.5, 52),   # D3 quiet resignation (breathes before Bar 0!)
    ]

    # Noble French Horn swells on key tragic landmarks: (beat, dur_beats, pitch, vel)
    horn_events: List[Tuple[float, float, int, int]] = [
        (16.0, 3.6, 53, 66),   # F3 over Bbmaj7
        (24.0, 3.5, 52, 62),   # E3 over Eø7
        (40.0, 3.6, 57, 74),   # A3 over F (noble warmth!)
        (44.0, 3.5, 55, 70),   # G3 over Gm
        (48.0, 3.8, 58, 78),   # Bb3 over Bb climax
        (52.0, 3.6, 57, 74),   # A3 over A7sus4
        (56.0, 3.4, 52, 66),   # E3 over A7
    ]

    # Render 2 complete cycles + 2 extra lead-in bars of cycle 3 so reverb & seamless wrap are exact
    total_bars = bars_per_cycle * 2 + 2

    for abs_bar in range(total_bars):
        b = abs_bar % bars_per_cycle
        cycle_idx = abs_bar // bars_per_cycle
        rng = random.Random(1000 + b * 31)  # Identical per-bar humanization across cycles for exact loop match!
        bar_start = abs_bar * bar_ticks
        bar_end = bar_start + bar_ticks
        ch = chords[b]

        # Dynamic arc across the 16 bars (subtle swell in bars 8-13, hushed mist in 0-2 & 15)
        stanza_lift = 1.0 if b < 8 else (1.16 if b <= 13 else 0.92)

        # 1. Contrabass deep bowed foundation (D1..G2)
        cb_vel = clamp_midi(74 * stanza_lift)
        t["contrabass"].note(bar_start + rng.randint(0, 8), bar_ticks - 90, ch["bass"], cb_vel)
        if b in (0, 1, 2, 8, 12, 15):
            # Subtle octave-below sub-double for immense cathedral depth (D1=26, F1=29, Bb1=34)
            t["contrabass"].note(bar_start + 12, bar_ticks - 110, ch["sub"], clamp_midi(cb_vel * 0.78))
        t["contrabass"].expression_arc(
            bar_start, bar_end - 80,
            start_val=42, peak_val=clamp_midi(98 * stanza_lift), end_val=48, peak_pos=0.40, steps=14,
        )

        # 2. Church Organ solemn liturgical cathedral chords
        org_vel = clamp_midi(58 * stanza_lift)
        for idx, p in enumerate(ch["organ"]):
            t["organ"].note(bar_start + idx * 6, bar_ticks - 65, p, clamp_midi(org_vel - idx * 2))
        t["organ"].expression_arc(
            bar_start, bar_end - 60,
            start_val=38, peak_val=clamp_midi(82 * stanza_lift), end_val=42, peak_pos=0.48, steps=16,
        )

        # 3. String Ensemble 1 & Slow Strings dark orchestral bed
        str_base = 44 if b < 2 else (56 if b < 4 else (66 if b < 8 else (78 if b <= 13 else 54)))
        for idx, p in enumerate(ch["str"]):
            t["strings"].note(bar_start + 15 + idx * 10, bar_ticks - 120, p, clamp_midi(str_base - idx))
            t["slow_str"].note(bar_start + 25 + idx * 12, bar_ticks - 100, p, clamp_midi(str_base * 0.90))
        # Tender upper violin/string shimmer in Stanza 2 (bars 8-13) echoing the abbey height
        if 8 <= b <= 13:
            shimmer_pitch = ch["str"][-1] + 12
            if shimmer_pitch <= 81:
                t["slow_str"].note(bar_start + TPQN // 2, bar_ticks - TPQN // 2 - 120, shimmer_pitch, clamp_midi(str_base * 0.68))
        t["strings"].expression_arc(
            bar_start, bar_end - 90,
            start_val=30, peak_val=clamp_midi(90 * stanza_lift), end_val=34, peak_pos=0.50, steps=16,
        )
        t["slow_str"].expression_arc(
            bar_start, bar_end - 80,
            start_val=26, peak_val=clamp_midi(86 * stanza_lift), end_val=30, peak_pos=0.55, steps=14,
        )

        # 4. Voice Oohs (ghostly abbey chant pad throughout)
        ooh_vel = clamp_midi(62 * stanza_lift)
        for idx, p in enumerate(ch["ooh"]):
            t["voice_ooh"].note(bar_start + 20 + idx * 12, bar_ticks - 130, p, clamp_midi(ooh_vel))
        t["voice_ooh"].expression_arc(
            bar_start, bar_end - 110,
            start_val=32, peak_val=clamp_midi(86 * stanza_lift), end_val=30, peak_pos=0.48, steps=16,
        )

        # 5. Choir Aahs (tragic cathedral sighs on bar 3, 4, 6, 7 & blooming stanza 2 bars 8-15!)
        if ch["aah"]:
            aah_vel = 60 if b < 8 else (78 if b <= 13 else 54)
            for idx, p in enumerate(ch["aah"]):
                # Slight vocal stagger so voices bloom organically like a real choir
                t["choir_aah"].note(bar_start + 35 + idx * 18, bar_ticks - 160, p, clamp_midi(aah_vel + idx * 2))
            t["choir_aah"].expression_arc(
                bar_start, bar_end - 140,
                start_val=26, peak_val=clamp_midi((78 if b < 8 else 104) * (0.75 if b == 15 else 1.0)),
                end_val=24, peak_pos=0.52, steps=18,
            )

        # 6. Acoustic Grand Piano (warm dark felt-style broken chords & sparse teardrops, low vel 42-66!)
        t["piano"].pedal_cycle(bar_start, bar_end, lift_before=32, press_after=20)
        pnotes = ch["piano"]
        # Gentle beat-1 bass + rolling broken figure on beats 2, 2.5, 3.5
        t["piano"].note(bar_start + rng.randint(0, 8), int(TPQN * 3.5), pnotes[0], clamp_midi(52 + rng.randint(-3, 4)))
        t["piano"].note(bar_start + int(TPQN * 0.5) + rng.randint(-6, 6), int(TPQN * 2.8), pnotes[1], clamp_midi(46 + rng.randint(-3, 3)))
        t["piano"].note(bar_start + TPQN + rng.randint(-6, 8), int(TPQN * 2.5), pnotes[2], clamp_midi(54 + rng.randint(-4, 4)))
        t["piano"].note(bar_start + int(TPQN * 2.0) + rng.randint(-8, 8), int(TPQN * 1.8), pnotes[3], clamp_midi(58 + rng.randint(-4, 4)))
        if len(pnotes) >= 5 and b in (0, 2, 4, 7, 8, 10, 12, 14):
            # Poignant crystalline high piano droplet in cello breathing space
            t["piano"].note(
                bar_start + int(TPQN * 3.0) + rng.randint(-6, 8),
                int(TPQN * 0.95),
                pnotes[4],
                clamp_midi(50 + (8 if b >= 8 else 0) + rng.randint(-3, 3)),
            )

        # 7. Orchestral Harp (mournful dark Celtic rolling 8th-note arpeggios)
        harp_seq = ch["harp"]
        for step_i, hp in enumerate(harp_seq):
            # Leave gentle breathing space on bar 15 last two 8ths so mist opens into Bar 0
            if b == 15 and step_i >= 6:
                continue
            ht = bar_start + step_i * (TPQN // 2) + rng.randint(-7, 9)
            # Natural harp phrasing contour (warm swell into middle of bar)
            contour = 1.0 + 0.14 * math.sin((step_i / max(1, len(harp_seq) - 1)) * math.pi)
            hv = clamp_midi((46 + (8 if b >= 8 else 0)) * contour + rng.randint(-4, 4), 32, 74)
            t["harp"].note(max(0, ht), int(TPQN * 1.35), hp, hv)

        # 8. Harpsichord (subtle antique baroque counter-ornaments in bars 4-7 & 11-14)
        if ch["hpsi"] and b in (4, 5, 6, 7, 11, 12, 13, 14):
            for idx, hp in enumerate(ch["hpsi"]):
                # Delicate syncopated baroque filigree on beats 1.5, 2.5, 3.0, 3.5
                beat_pos = [1.5, 2.5, 3.0, 3.5][idx % 4]
                ht = bar_start + int(beat_pos * TPQN) + rng.randint(-6, 6)
                hv = clamp_midi(40 + (6 if b >= 11 else 0) + rng.randint(-4, 4), 30, 56)
                t["harpsichord"].note(ht, int(TPQN * 0.65), hp, hv)

        # 9. Submerged Bronze Bell of Ys (tolling solemnly on Bars 0 & 8!)
        if b in (0, 8):
            bell_vel = 66 if b == 0 else 72
            t["bells"].note(bar_start + 4, int(TPQN * 3.8), 62, bell_vel)       # D4 bronze nominal
            t["bells"].note(bar_start + 14, int(TPQN * 3.8), 50, bell_vel - 14)  # D3 deep hum partial
            if b == 8:
                t["bells"].note(bar_start + 22, int(TPQN * 3.5), 57, bell_vel - 24)  # A3 faint cathedral fifth

        # 10. Very distant soft Timpani heartbeat swell on Bar 12 climax & Bar 14 cadence
        if b == 12:
            t["timpani"].note(bar_start, TPQN * 2, 34, 56)  # Bb1
        elif b == 14:
            t["timpani"].note(bar_start + TPQN * 2, TPQN * 2, 33, 50)  # A1 soft rumble

    # Write Solo Cello & French Horns across cycles 0, 1, and lead-in of cycle 2
    max_tick = total_bars * bar_ticks
    for cycle_idx in range(3):
        base = cycle_idx * cycle_ticks
        for beat_off, dur_b, pitch, vel, scoop, vib in cello_melody:
            st = base + int(round(beat_off * TPQN))
            if st >= max_tick:
                continue
            dur = int(round(dur_b * TPQN))
            # Expressive bow phrasing: slight breath gap before end of note
            note_dur = max(60, dur - 38)
            t["cello"].note(st, note_dur, pitch, vel)
            t["cello"].expression_arc(
                st, st + note_dur,
                start_val=max(38, vel - 28),
                peak_val=min(122, vel + 22),
                end_val=max(32, vel - 34),
                peak_pos=0.42,
                steps=max(8, int(dur_b * 8)),
            )
            if dur_b >= 1.2:
                t["cello"].vibrato_arc(st, st + note_dur, delay_frac=0.22, peak_val=vib, end_val=10, steps=10)
            else:
                t["cello"].cc(st, 1, 14)
            if abs(scoop) > 0.05:
                t["cello"].pitch_scoop(st, scoop, slide_ticks=min(130, note_dur // 4), steps=9)
            else:
                t["cello"].pitch_bend(st, 8192)

        for beat_off, dur_b, pitch, vel in horn_events:
            st = base + int(round(beat_off * TPQN))
            if st >= max_tick:
                continue
            dur = int(round(dur_b * TPQN))
            t["horns"].note(st, dur, pitch, vel)
            t["horns"].expression_arc(
                st, st + dur,
                start_val=24, peak_val=min(110, vel + 26), end_val=22, peak_pos=0.52, steps=16,
            )

    midi.write(midi_path, min_end_tick=max_tick + TPQN * 4)
    return loop_duration


# ==============================================================================
# PIECE 2: THEME BATTLE — "Requiem de l'Annwn"
# 125 BPM, 3/4 Gothic Waltz of Doom, 40 bars = 57.600 seconds exact seamless loop
#   Bars 0..15  (1–16):  Relentless ominous stalking build
#   Bars 16..31 (17–32): Spine-chilling Dark Souls 3 / Abyss Watchers climactic chorus!
#   Bars 32..39 (33–40): Dark Requiem turnaround surging straight back into Bar 0!
# ==============================================================================
def compose_battle(midi_path: Path) -> float:
    bpm = 125.0
    bars_per_cycle = 40
    beats_per_bar = 3
    bar_ticks = beats_per_bar * TPQN  # 1440 ticks = 1.440s at 125 BPM
    cycle_ticks = bars_per_cycle * bar_ticks  # 57600 ticks = 57.600s exact!
    loop_duration = bars_per_cycle * beats_per_bar * (60.0 / bpm)  # 57.600s exact!

    midi = MidiFile(bpm=bpm, numer=3, denom=4, title="Requiem de l'Annwn")
    mix = {
        "cello":       (110, 68,  76,  8),
        "contrabass":  (108, 66,  44,  4),
        "strings":     (94,  52,  82, 16),
        "slow_str":    (80,  76,  88, 18),
        "organ":       (92,  64,  96, 12),
        "choir_aah":   (104, 72,  98, 16),
        "voice_ooh":   (88,  54,  98, 14),
        "piano":       (92,  48,  68,  0),
        "harpsichord": (64,  84,  58,  0),
        "harp":        (76,  38,  78,  0),
        "perc":        (104, 64,  72,  0),
        "timpani":     (112, 56,  66,  0),
        "horns":       (106, 44,  86,  6),
        "bells":       (92,  88, 114,  0),
        "tremolo":     (78,  62,  86, 10),
    }
    t = setup_orchestra_tracks(midi, mix)

    # Chord templates by name for rich orchestral voicings
    CHORD_DB: Dict[str, dict] = {
        "Dm": {
            "root": 38, "sub": 26, "timp": 38,
            "organ": [38, 45, 50, 53, 57],
            "str": [50, 53, 57, 62],
            "choir_lo": [38, 45, 50],
            "choir_hi": [53, 57, 62],
            "horns": [50, 57, 62],
            "arp": [50, 53, 57, 62, 57, 53],
            "hpsi": [62, 65, 69, 74, 69, 65, 62, 65, 69, 74, 72, 69],
        },
        "Bb": {
            "root": 34, "sub": 34, "timp": 34,
            "organ": [34, 46, 50, 53, 58],
            "str": [46, 50, 53, 58],
            "choir_lo": [34, 46, 50],
            "choir_hi": [53, 58, 62],
            "horns": [46, 53, 58],
            "arp": [46, 50, 53, 58, 53, 50],
            "hpsi": [62, 65, 70, 74, 70, 65, 62, 65, 70, 74, 70, 69],
        },
        "Gm": {
            "root": 31, "sub": 31, "timp": 31,
            "organ": [31, 43, 50, 55, 58],
            "str": [43, 50, 55, 58],
            "choir_lo": [43, 50, 55],
            "choir_hi": [55, 58, 62],
            "horns": [50, 55, 58],
            "arp": [43, 46, 50, 55, 58, 55],
            "hpsi": [67, 70, 74, 79, 74, 70, 67, 70, 74, 77, 74, 70],
        },
        "A7": {
            "root": 33, "sub": 33, "timp": 33,
            "organ": [33, 45, 52, 55, 61],
            "str": [45, 49, 52, 55],
            "choir_lo": [45, 49, 52],
            "choir_hi": [52, 55, 61],
            "horns": [45, 52, 57],
            "arp": [45, 49, 52, 55, 61, 55],
            "hpsi": [64, 67, 69, 73, 76, 73, 69, 73, 76, 79, 76, 73],
        },
        "C": {
            "root": 36, "sub": 36, "timp": 36,
            "organ": [36, 48, 52, 55, 60],
            "str": [48, 52, 55, 60],
            "choir_lo": [36, 48, 52],
            "choir_hi": [55, 60, 64],
            "horns": [48, 55, 60],
            "arp": [48, 52, 55, 60, 55, 52],
            "hpsi": [72, 67, 64, 60, 64, 67, 72, 76, 72, 67, 64, 67],
        },
        "A7b9": {
            "root": 33, "sub": 33, "timp": 33,
            "organ": [33, 45, 52, 55, 58, 61],
            "str": [45, 52, 55, 58],
            "choir_lo": [45, 52, 58],
            "choir_hi": [55, 58, 61],
            "horns": [45, 52, 58],
            "arp": [45, 52, 55, 58, 61, 58],
            "hpsi": [69, 70, 73, 76, 79, 76, 73, 70, 69, 73, 76, 79],
        },
        "Dm/F": {
            "root": 41, "sub": 29, "timp": 38,
            "organ": [41, 45, 50, 53, 57, 62],
            "str": [41, 50, 53, 57],
            "choir_lo": [41, 50, 57],
            "choir_hi": [53, 57, 62],
            "horns": [50, 53, 62],
            "arp": [41, 50, 53, 57, 62, 57],
            "hpsi": [65, 69, 74, 77, 81, 77, 74, 69, 65, 74, 77, 74],
        },
        "Eb": {
            "root": 39, "sub": 27, "timp": 39,
            "organ": [39, 46, 51, 55, 58, 63],
            "str": [46, 51, 55, 58],
            "choir_lo": [39, 46, 55],
            "choir_hi": [55, 58, 63],
            "horns": [51, 55, 63],
            "arp": [39, 46, 51, 55, 58, 55],
            "hpsi": [63, 67, 70, 75, 79, 75, 70, 67, 63, 70, 75, 70],
        },
        "Eb/D": {
            "root": 38, "sub": 26, "timp": 38,
            "organ": [38, 46, 51, 55, 58],
            "str": [51, 55, 58, 63],
            "choir_lo": [38, 46, 51],
            "choir_hi": [55, 58, 63],
            "horns": [51, 55, 58],
            "arp": [38, 46, 51, 55, 58, 55],
            "hpsi": [63, 67, 70, 75, 70, 67, 63, 67, 70, 75, 70, 67],
        },
        "Gm/D": {
            "root": 38, "sub": 26, "timp": 38,
            "organ": [38, 43, 50, 55, 58],
            "str": [50, 55, 58, 62],
            "choir_lo": [38, 43, 50],
            "choir_hi": [55, 58, 62],
            "horns": [50, 55, 62],
            "arp": [38, 43, 50, 55, 58, 55],
            "hpsi": [62, 67, 70, 74, 70, 67, 62, 67, 70, 74, 70, 67],
        },
        "Eø7": {
            "root": 40, "sub": 28, "timp": 40,
            "organ": [40, 46, 52, 55, 58, 62],
            "str": [46, 52, 55, 58],
            "choir_lo": [40, 46, 52],
            "choir_hi": [52, 58, 62],
            "horns": [52, 55, 58],
            "arp": [40, 46, 52, 55, 58, 55],
            "hpsi": [64, 67, 70, 74, 76, 74, 70, 67, 64, 70, 74, 70],
        },
    }

    # 40-bar progression (0-indexed):
    # 0-7:   Ominous dark build
    # 8-15:  First tragic statement building to eruption
    # 16-31: SPINE-CHILLING CLIMACTIC CHORUS (1-based bars 17-32!)
    # 32-39: Dark Requiem turnaround surging right back into Bar 0!
    progression = [
        # Bars 0-7 (A1)
        "Dm", "Bb", "Gm", "A7",
        "Dm", "C",  "Bb", "A7b9",
        # Bars 8-15 (A2 — rising charge)
        "Dm", "Bb", "Gm", "A7",
        "Gm", "Dm/F", "Eø7", "A7",
        # Bars 16-31 (B — CLIMACTIC CHORUS, bars 17-32!)
        "Dm", "Bb", "Gm", "A7",
        "Dm", "C",  "Bb", "A7b9",
        "Gm", "Dm/F", "Eb", "A7",
        "Bb", "Gm", "Eø7", "A7",
        # Bars 32-39 (C — Requiem Turnaround)
        "Dm", "Eb/D", "Gm/D", "A7b9",
        "Bb", "Gm", "Eø7", "A7",
    ]
    assert len(progression) == bars_per_cycle

    # Soaring Tragic Soprano Choir + Lead Cello melody events:
    # (bar_idx, beat_in_bar, dur_beats, soprano_pitch, vel, double_cello, double_horn)
    lead_melody: List[Tuple[int, float, float, int, int, bool, bool]] = [
        # Bars 8-15 (First tragic theme — Alto/Soprano + Solo Cello octave lower)
        (8,  0.0, 2.5, 69, 86, True,  False),  # A4
        (9,  0.0, 2.0, 70, 88, True,  False),  # Bb4
        (9,  2.0, 1.0, 69, 80, True,  False),  # A4
        (10, 0.0, 2.0, 67, 86, True,  False),  # G4
        (10, 2.0, 1.0, 65, 80, True,  False),  # F4
        (11, 0.0, 2.8, 64, 88, True,  False),  # E4
        (12, 0.0, 2.0, 67, 92, True,  True),   # G4
        (12, 2.0, 1.0, 70, 94, True,  True),   # Bb4
        (13, 0.0, 2.6, 69, 94, True,  True),   # A4
        (14, 0.0, 1.8, 70, 96, True,  True),   # Bb4 (tritone grief!)
        (14, 2.0, 1.0, 67, 88, True,  False),  # G4
        (15, 0.0, 2.0, 69, 98, True,  True),   # A4
        (15, 2.0, 0.9, 73, 100, True, False),  # C#5 leading into CLIMAX!

        # Bars 16-19 (CLIMAX PART 1 — Dm -> Bb -> Gm -> A7)
        (16, 0.0, 2.6, 74, 108, True, True),   # D5!!
        (17, 0.0, 2.0, 70, 106, True, True),   # Bb4
        (17, 2.0, 1.0, 74, 102, True, False),  # D5
        (18, 0.0, 2.0, 74, 108, True, True),   # D5
        (18, 2.0, 1.0, 70, 100, True, False),  # Bb4
        (19, 0.0, 2.8, 69, 106, True, True),   # A4

        # Bars 20-23 (CLIMAX PART 2 — Dm -> C -> Bb -> A7b9)
        (20, 0.0, 2.6, 74, 110, True, True),   # D5
        (21, 0.0, 2.0, 72, 108, True, True),   # C5
        (21, 2.0, 1.0, 70, 102, True, False),  # Bb4
        (22, 0.0, 2.0, 70, 110, True, True),   # Bb4
        (22, 2.0, 1.0, 69, 102, True, False),  # A4
        (23, 0.0, 1.6, 70, 112, True, True),   # Bb4 (searing b9 anguish!)
        (23, 1.6, 1.3, 69, 104, True, False),  # A4

        # Bars 24-27 (COLOSSAL PEAK — Gm -> Dm/F -> Eb -> A7!)
        (24, 0.0, 2.0, 74, 114, True, True),   # D5
        (24, 2.0, 1.0, 77, 116, True, True),   # F5!
        (25, 0.0, 2.6, 77, 118, True, True),   # F5!! (soaring over Dm/F!)
        (26, 0.0, 2.6, 75, 116, True, True),   # Eb5!! (Phrygian gothic majesty!)
        (27, 0.0, 2.8, 73, 114, True, True),   # C#5!! (piercing dominant!)

        # Bars 28-31 (CLIMAX DESCENT — Bb -> Gm -> Eø7 -> A7)
        (28, 0.0, 2.5, 74, 112, True, True),   # D5
        (29, 0.0, 2.5, 70, 108, True, True),   # Bb4
        (30, 0.0, 1.6, 70, 110, True, True),   # Bb4
        (30, 1.6, 1.4, 67, 102, True, False),  # G4
        (31, 0.0, 2.0, 69, 110, True, True),   # A4
        (31, 2.0, 0.9, 73, 108, True, True),   # C#5 -> resolves to Bar 32 Dm!

        # Bars 32-39 (REQUIEM TURNAROUND — haunting descent then thunderous ramp back to Bar 0)
        (32, 0.0, 2.8, 74, 100, True, False),  # D5 sigh
        (33, 0.0, 2.6, 75, 96,  True, False),  # Eb5 Phrygian cry over Eb/D
        (34, 0.0, 2.6, 70, 92,  True, False),  # Bb4 over Gm/D
        (35, 0.0, 2.6, 69, 90,  True, False),  # A4 over A7b9
        (36, 0.0, 2.5, 70, 94,  True, True),   # Bb4 rebuilding!
        (37, 0.0, 2.5, 67, 96,  True, True),   # G4
        (38, 0.0, 2.6, 70, 102, True, True),   # Bb4
        (39, 0.0, 2.0, 69, 106, True, True),   # A4
        (39, 2.0, 0.9, 73, 108, True, True),   # C#5 -> launches straight into Bar 0!
    ]

    # Noble French Horn counter-calls during bars 4-7 (building menace)
    horn_intro_calls: List[Tuple[int, float, float, int, int]] = [
        (4, 0.0, 2.6, 50, 82),  # D3
        (5, 0.0, 2.6, 52, 84),  # E3
        (6, 0.0, 2.6, 53, 88),  # F3
        (7, 0.0, 2.6, 52, 90),  # E3 -> A7b9
    ]

    # Render 2 full cycles + 2 extra bars of cycle 3 for sample-exact seamless wrap
    total_bars = bars_per_cycle * 2 + 2

    for abs_bar in range(total_bars):
        b = abs_bar % bars_per_cycle
        rng = random.Random(2000 + b * 47)
        bar_start = abs_bar * bar_ticks
        bar_end = bar_start + bar_ticks
        cname = progression[b]
        ch = CHORD_DB[cname]

        is_intro = b < 8
        is_build = 8 <= b < 16
        is_climax = 16 <= b < 32
        is_coda = b >= 32

        intensity = 0.78 if is_intro else (0.92 if is_build else (1.12 if is_climax else 0.94))
        if b in (38, 39):
            intensity = 1.08  # Surging ramp back into Bar 0

        # 1. TIMPANI + CONCERT BASS DRUM (Orchestra Kit) — Relentless 3/4 Waltz of Doom!
        # Heavy beat 1 BOOM, tense beat 2.5/3 pickups!
        t_vel = clamp_midi(98 * intensity)
        t["timpani"].note(bar_start, TPQN, ch["timp"], t_vel)
        t["perc"].note(bar_start, TPQN, 36, clamp_midi(96 * intensity))  # Orch Bass Drum (Gran Cassa)

        # Beat 2 & 3 waltz drive (BOOM - boom - boom-da!)
        if not (is_coda and b in (32, 33, 34)):
            t["timpani"].note(bar_start + TPQN * 2, TPQN // 2, ch["timp"], clamp_midi(76 * intensity))
            t["perc"].note(bar_start + TPQN * 2, TPQN // 2, 36, clamp_midi(70 * intensity))
            if is_climax or b in (3, 7, 11, 14, 15, 37, 38, 39):
                t["timpani"].note(bar_start + int(TPQN * 2.5), TPQN // 2, ch["timp"] + (7 if ch["timp"] <= 36 else -5), clamp_midi(82 * intensity))

        # Thunderous Timpani roll on structural transition bars (7, 15, 23, 31, 39)!
        if b in (7, 15, 23, 31, 39):
            roll_steps = 12
            for rs in range(roll_steps):
                rt = bar_start + int(rs * (bar_ticks / roll_steps))
                rv = clamp_midi(52 + rs * 6, 48, 122)
                t["timpani"].note(rt, int(bar_ticks / roll_steps) - 10, ch["timp"], rv)
            # Subtle orchestral military snare tension roll on bars 15, 31, 39
            if b in (15, 31, 39):
                for rs in range(6, 12):
                    rt = bar_start + int(rs * (bar_ticks / 12))
                    t["perc"].note(rt, 90, 38, clamp_midi(42 + (rs - 6) * 10, 40, 96))

        # Symphonic Crash Cymbal (Orchcrash note 59) on monumental downbeats!
        if b in (0, 16, 20, 24, 28, 32):
            cym_vel = 104 if is_climax else 82
            t["perc"].note(bar_start, bar_ticks, 59, cym_vel)

        # 2. CONTRABASS — Massive bowed 3/4 waltz pulse!
        cb_vel = clamp_midi(92 * intensity)
        t["contrabass"].note(bar_start, int(TPQN * 1.45), ch["root"], cb_vel)
        t["contrabass"].note(bar_start + 8, int(TPQN * 1.4), ch["sub"], clamp_midi(cb_vel * 0.85))
        t["contrabass"].note(bar_start + int(TPQN * 1.5), int(TPQN * 0.9), ch["root"], clamp_midi(cb_vel * 0.78))
        t["contrabass"].note(bar_start + int(TPQN * 2.5), int(TPQN * 0.45), ch["root"], clamp_midi(cb_vel * 0.86))
        t["contrabass"].expression_arc(bar_start, bar_end - 40, 72, clamp_midi(112 * min(1.08, intensity)), 78, 0.35, 10)

        # 3. CHURCH ORGAN — Colossal Gothic cathedral chords!
        org_vel = clamp_midi(70 * intensity)
        for idx, p in enumerate(ch["organ"]):
            t["organ"].note(bar_start + idx * 5, bar_ticks - 45, p, clamp_midi(org_vel - idx * 2))
        t["organ"].expression_arc(
            bar_start, bar_end - 40,
            start_val=clamp_midi(56 * intensity),
            peak_val=clamp_midi(102 * min(1.12, intensity)),
            end_val=clamp_midi(62 * intensity),
            peak_pos=0.40, steps=12,
        )

        # 4. DRAMATIC GRAND PIANO — Pounding Gothic bass octaves & dark waltz chords!
        t["piano"].pedal_cycle(bar_start, bar_end, lift_before=24, press_after=14)
        p_vel = clamp_midi(74 * intensity)
        t["piano"].note(bar_start + rng.randint(0, 6), int(TPQN * 1.3), ch["root"], p_vel)
        t["piano"].note(bar_start + rng.randint(2, 8), int(TPQN * 1.3), ch["root"] + 12, clamp_midi(p_vel - 6))
        # Dark resonant waltz chord on beat 2 & beat 3
        rolled_chord(t["piano"], bar_start + TPQN, int(TPQN * 0.85), ch["str"][:3], clamp_midi(58 * intensity), rng, roll_step=7)
        rolled_chord(t["piano"], bar_start + TPQN * 2, int(TPQN * 0.85), ch["str"][1:], clamp_midi(64 * intensity), rng, roll_step=7)

        # 5. URGENT DRIVING CELLO + STRING ENSEMBLE + HARPSICHORD BAROQUE ARPEGGIOS!
        # 6 eighth-notes per 3/4 bar: Cello drives bars 0-7; String Ensemble plays bold 3/4 marcato bowing;
        # Slow Strings holds the lush brooding cathedral sustain underneath!
        arp = ch["arp"]
        for i, ap in enumerate(arp):
            st = bar_start + i * (TPQN // 2) + rng.randint(-4, 5)
            accent = 1.12 if i == 0 else (1.04 if i in (2, 4) else 0.88)
            av = clamp_midi(76 * intensity * accent, 48, 112)
            # Cello drives the ferocious 8th-note ostinato during intro (bars 0-7) before soaring on lead (bars 8-39)
            if is_intro:
                t["cello"].note(max(0, st), int(TPQN * 0.44), ap, av)
            # String Ensemble: fierce rhythmic waltz bow drive on 8th-note accents (beats 1, 2, 2.5, 3)
            if i in (0, 2, 3, 4):
                bow_dur = int(TPQN * (0.85 if i == 0 else 0.44))
                bow_v = clamp_midi((76 if i == 0 else 64) * intensity, 46, 108)
                for s_idx, sp in enumerate(ch["str"]):
                    t["strings"].note(max(0, st + s_idx * 4), bow_dur, sp, clamp_midi(bow_v - s_idx * 2))
            if i == 0:
                for s_idx, sp in enumerate(ch["str"]):
                    t["slow_str"].note(bar_start + s_idx * 10, bar_ticks - 50, sp + 12, clamp_midi((58 if is_intro else 80) * intensity))
        t["strings"].expression_arc(
            bar_start, bar_end - 45,
            start_val=clamp_midi(66 * intensity),
            peak_val=clamp_midi(110 * min(1.10, intensity)),
            end_val=clamp_midi(72 * intensity),
            peak_pos=0.45, steps=12,
        )
        t["slow_str"].expression_arc(
            bar_start, bar_end - 45,
            start_val=48, peak_val=clamp_midi(100 * min(1.10, intensity)), end_val=54, peak_pos=0.50, steps=12,
        )

        # Tremolo Strings tension layer (bars 4-31 & 36-39!)
        if not is_intro or b >= 4:
            tr_vel = clamp_midi((54 if b < 16 else 78) * intensity)
            t["tremolo"].note(bar_start, bar_ticks - 40, ch["str"][-1] + 12, tr_vel)
            t["tremolo"].expression_arc(
                bar_start, bar_end - 40,
                start_val=36, peak_val=clamp_midi(94 * min(1.1, intensity)), end_val=44, peak_pos=0.65, steps=10,
            )

        # Harpsichord ferocious 16th-note baroque arpeggios (12 sixteenths per 3/4 bar!)
        hpsi = ch["hpsi"]
        for i, hp in enumerate(hpsi):
            # Breathe slightly during solemn bars 32-35 so the Requiem echo hits hard
            if is_coda and b in (32, 33, 34) and i % 2 == 1:
                continue
            ht = bar_start + i * (TPQN // 4) + rng.randint(-4, 4)
            accent = 1.14 if i in (0, 4, 8) else 0.88
            hv = clamp_midi(56 * intensity * accent + rng.randint(-3, 3), 36, 82)
            t["harpsichord"].note(max(0, ht), int(TPQN * 0.24), hp, hv)

        # 6. CHORAL LAYERS — Low menacing Bass/Tenor Voice Oohs & Choir Aahs harmony bed!
        ooh_v = clamp_midi(72 * intensity)
        for idx, p in enumerate(ch["choir_lo"]):
            t["voice_ooh"].note(bar_start + idx * 10, bar_ticks - 60, p, ooh_v)
        t["voice_ooh"].expression_arc(
            bar_start, bar_end - 55,
            start_val=50, peak_val=clamp_midi(100 * min(1.1, intensity)), end_val=56, peak_pos=0.45, steps=12,
        )

        # Full SATB harmonic choir accompaniment (joins richly from bar 8 onward, colossal in bars 16-31!)
        if b >= 8 or is_coda:
            ch_v = clamp_midi((68 if is_build else (92 if is_climax else 76)))
            for idx, p in enumerate(ch["choir_hi"]):
                t["choir_aah"].note(bar_start + 12 + idx * 10, bar_ticks - 80, p, clamp_midi(ch_v))
            t["choir_aah"].expression_arc(
                bar_start, bar_end - 70,
                start_val=48, peak_val=clamp_midi(110 if is_climax else 88), end_val=56, peak_pos=0.46, steps=14,
            )

        # 7. FRENCH HORNS — Colossal tragic brass chords in climax & ramp!
        if is_climax or b in (12, 13, 14, 15, 36, 37, 38, 39):
            hv = clamp_midi(84 * intensity)
            for idx, p in enumerate(ch["horns"]):
                t["horns"].note(bar_start + idx * 8, bar_ticks - 65, p, clamp_midi(hv - idx * 3))
            t["horns"].expression_arc(
                bar_start, bar_end - 60,
                start_val=52, peak_val=clamp_midi(112 if is_climax else 96), end_val=58, peak_pos=0.44, steps=12,
            )

        # 8. ORCHESTRAL HARP — Dramatic upward sweeping accents on climax downbeats!
        if is_climax and b in (16, 20, 24, 28):
            gliss = [ch["root"] + 12] + ch["str"] + [ch["str"][0] + 12, ch["str"][1] + 12]
            for gi, gp in enumerate(gliss):
                t["harp"].note(bar_start + gi * 36, TPQN * 2, gp, clamp_midi(72 + gi * 4, 60, 100))

        # 9. SUBMERGED BELL OF YS — Cataclysmic gothic toll on bars 0, 16, 24, 26, 32!
        if b in (0, 16, 24, 26, 32):
            bell_p = 63 if b == 26 else 62  # Eb4 on Phrygian Eb bar 26, D4 elsewhere!
            bv = 92 if is_climax else 78
            t["bells"].note(bar_start, bar_ticks * 2 - 60, bell_p, bv)
            t["bells"].note(bar_start + 10, bar_ticks * 2 - 60, bell_p - 12, bv - 14)

    # Write Soaring Lead Soprano Choir + Octave-Lower Solo Cello + Horn Counter-Calls across cycles
    max_tick = total_bars * bar_ticks
    for cycle_idx in range(3):
        base = cycle_idx * cycle_ticks

        # Intro brooding French horn calls (bars 4-7)
        for bar_i, beat_in, dur_b, pitch, vel in horn_intro_calls:
            st = base + bar_i * bar_ticks + int(round(beat_in * TPQN))
            if st >= max_tick:
                continue
            dur = int(round(dur_b * TPQN))
            t["horns"].note(st, dur, pitch, vel)
            t["horns"].expression_arc(st, st + dur, 38, min(114, vel + 22), 42, 0.45, 12)

        # Soaring tragic Soprano Choir + passionate Solo Cello melody!
        for bar_i, beat_in, dur_b, pitch, vel, dbl_cello, dbl_horn in lead_melody:
            st = base + bar_i * bar_ticks + int(round(beat_in * TPQN))
            if st >= max_tick:
                continue
            dur = max(60, int(round(dur_b * TPQN)) - 26)
            # Soprano Choir melody (prominent over inner choir bed)
            t["choir_aah"].note(st, dur, pitch, min(124, vel + 4))
            # Passionate Solo Cello singing one octave lower (rich fiery tenor/alto register!)
            if dbl_cello:
                c_pitch = pitch - 12
                t["cello"].note(st, dur, c_pitch, clamp_midi(vel - 2))
                t["cello"].expression_arc(
                    st, st + dur,
                    start_val=max(54, vel - 22),
                    peak_val=min(125, vel + 14),
                    end_val=max(50, vel - 26),
                    peak_pos=0.40, steps=10,
                )
                if dur_b >= 1.5:
                    t["cello"].vibrato_arc(st, st + dur, delay_frac=0.18, peak_val=68, end_val=16, steps=8)
                else:
                    t["cello"].cc(st, 1, 22)
            # Heroic French Horn soaring counter-doubling on apex moments (avoid exact pitch overlap with chord)
            if dbl_horn and bar_i >= 16:
                h_pitch = pitch - 12
                chord_horns = CHORD_DB[progression[bar_i]]["horns"]
                if h_pitch not in chord_horns:
                    t["horns"].note(st + 6, dur, h_pitch, clamp_midi(vel - 10))

    # Ensure cello CC11 stays strong during intro ostinato (bars 0-7 of each cycle)
    for cycle_idx in range(3):
        base = cycle_idx * cycle_ticks
        if base < max_tick:
            t["cello"].expression_arc(base, min(max_tick, base + 8 * bar_ticks), 78, 108, 96, 0.75, 24)

    midi.write(midi_path, min_end_tick=max_tick + TPQN * 4)
    return loop_duration


# ==============================================================================
# PIECE 3: STINGER PARRY COUNTER (~2.8s)
# Explosive Dark Souls 3 French Horns + Choir Aahs + Timpani roll + Tubular Bell
# D-minor -> A-major dramatic power-chord riposte blast!
# ==============================================================================
def compose_stinger_parry(midi_path: Path) -> float:
    bpm = 120.0  # 1 beat = 0.500s
    midi = MidiFile(bpm=bpm, numer=4, denom=4, title="Parry Counter Stinger")
    mix = {
        "cello":       (108, 66,  78,  8),
        "contrabass":  (114, 64,  48,  4),
        "strings":     (100, 52,  82, 16),
        "slow_str":    (86,  76,  86, 16),
        "organ":       (96,  64,  96, 12),
        "choir_aah":   (114, 72,  96, 16),
        "voice_ooh":   (80,  54,  96, 12),
        "piano":       (96,  48,  72,  0),
        "harpsichord": (62,  84,  60,  0),
        "harp":        (92,  40,  88,  0),
        "perc":        (114, 64,  74,  0),
        "timpani":     (120, 56,  68,  0),
        "horns":       (122, 46,  88,  6),
        "bells":       (108, 84, 114,  0),
        "tremolo":     (80,  62,  84, 10),
    }
    t = setup_orchestra_tracks(midi, mix)

    # Beat 0.0 (0.00s): Explosive Timpani fast roll pickup + Dm COLOSSAL POWER HIT!
    # Quick 120ms thunder roll (A1 -> D2) erupting right on beat 0.25 (0.125s)!
    t["timpani"].note(0, 55, 33, 88)
    t["timpani"].note(58, 55, 33, 102)
    hit1 = 115  # ~0.12s explosive riposte impact!
    hit2 = 576  # ~0.60s fierce A-major / D-minor triumphant blast!

    # HIT 1: Massive D minor power chord + Concert Bass Drum + Crash Cymbal + Bell of Ys!
    t["timpani"].note(hit1, 420, 38, 124)       # D2 thunder
    t["perc"].note(hit1, 450, 36, 122)          # Gran Cassa
    t["perc"].note(hit1, 1400, 59, 116)         # Symphonic Crash Cymbal!
    t["bells"].note(hit1, 1800, 62, 112)        # D4 Bronze Bell of Ys!
    t["bells"].note(hit1 + 10, 1800, 50, 96)    # D3 deep hum

    for p in (26, 38):
        t["contrabass"].note(hit1, 440, p, 116)
    for p in (38, 45, 50, 53, 57):
        t["organ"].note(hit1, 440, p, 104)
    for p in (50, 57, 62, 65):
        t["horns"].note(hit1, 440, p, 118)
    for p in (50, 57, 62, 65, 69):
        t["strings"].note(hit1, 440, p, 108)
    for p in (50, 53, 57, 62, 69):
        t["choir_aah"].note(hit1, 440, p, 116)
    t["piano"].note(hit1, 440, 26, 110)
    t["piano"].note(hit1 + 4, 440, 38, 112)

    # HIT 2: Explosive A-Major / A5 Dominant Power Chord Swell (0.60s -> 1.85s + cathedral tail to 2.80s!)
    dur2 = 1150  # ~1.20s held brass/choir roar
    t["timpani"].note(hit2 - 60, 55, 33, 98)
    t["timpani"].note(hit2, 850, 33, 126)       # A1 massive kettledrum
    t["perc"].note(hit2, 850, 36, 118)          # Gran Cassa
    t["bells"].note(hit2, 1600, 69, 102)        # A4 piercing bronze ring
    t["bells"].note(hit2 + 8, 1600, 57, 94)     # A3

    for p in (33, 45):
        t["contrabass"].note(hit2, dur2, p, 114)
    for p in (33, 45, 52, 57, 61):
        t["organ"].note(hit2, dur2, p, 106)
    for p in (45, 52, 57, 61, 64):
        t["horns"].note(hit2, dur2, p, 122)
    for p in (52, 57, 61, 64, 69):
        t["strings"].note(hit2, dur2, p, 112)
        t["tremolo"].note(hit2, dur2, p + 12 if p <= 64 else p, 92)
    for p in (57, 61, 64, 69, 73):
        t["choir_aah"].note(hit2, dur2, p, 120)
    t["cello"].note(hit1, 440, 62, 112)
    t["cello"].note(hit2, dur2, 61, 114)

    # Fiery upward Harp riposte glissando across Hit 2
    gliss = [45, 49, 52, 57, 61, 64, 69, 73, 76]
    for i, gp in enumerate(gliss):
        t["harp"].note(hit2 + i * 24, 900, gp, clamp_midi(82 + i * 4, 70, 118))

    # Expressive brass & choir bloom + natural cathedral decrescendo
    for key in ("horns", "choir_aah", "strings", "organ", "contrabass", "cello"):
        t[key].expression_arc(hit1, hit2 - 10, 96, 124, 104, 0.35, 8)
        t[key].expression_arc(hit2, hit2 + dur2, 106, 127, 40, 0.25, 16)

    midi.write(midi_path, min_end_tick=int(3.2 * 2 * TPQN))
    return 2.80


# ==============================================================================
# PIECE 4: STINGER MENHIR (~4.2s)
# Solemn ancient Church Organ + Deep Contrabass + Tubular Bell + Ethereal Voice Oohs
# ==============================================================================
def compose_stinger_menhir(midi_path: Path) -> float:
    bpm = 60.0  # 1 beat = 1.000s
    midi = MidiFile(bpm=bpm, numer=4, denom=4, title="Awakening of the Menhir")
    mix = {
        "cello":       (92,  66,  96,  8),
        "contrabass":  (112, 64,  64,  6),
        "strings":     (80,  52, 104, 20),
        "slow_str":    (84,  76, 108, 22),
        "organ":       (102, 64, 114, 16),
        "choir_aah":   (76,  74, 114, 18),
        "voice_ooh":   (104, 54, 116, 20),
        "piano":       (72,  48,  92,  0),
        "harpsichord": (40,  84,  80,  0),
        "harp":        (92,  40, 104,  0),
        "perc":        (60,  64,  90,  0),
        "timpani":     (82,  58,  86,  0),
        "horns":       (88,  44, 104,  8),
        "bells":       (104, 82, 122,  0),
        "tremolo":     (40,  64, 100, 12),
    }
    t = setup_orchestra_tracks(midi, mix)

    # 0.00s: Monolithic Bell of Ys + Deep Contrabass D1/D2 + Church Organ D-minor-add9 cathedral chord!
    hold = int(2.85 * TPQN)
    t["bells"].note(10, int(3.4 * TPQN), 62, 98)     # D4 ancient bronze toll
    t["bells"].note(22, int(3.4 * TPQN), 50, 88)     # D3 deep earth hum
    t["timpani"].note(0, int(2.0 * TPQN), 38, 76)    # Subtle deep earth rumble

    t["contrabass"].note(0, hold, 26, 98)            # D1
    t["contrabass"].note(10, hold, 38, 104)          # D2
    t["contrabass"].expression_arc(0, hold, 52, 116, 36, 0.35, 16)

    for idx, p in enumerate((38, 45, 50, 53, 57)):
        t["organ"].note(idx * 14, hold, p, clamp_midi(90 - idx * 3))
    # Mystic ancient add9 note (E4) blooms gently at 0.85s
    t["organ"].note(int(0.85 * TPQN), int(2.0 * TPQN), 64, 72)
    t["organ"].expression_arc(0, hold, 46, 112, 34, 0.42, 20)

    # Ethereal Voice Oohs & Slow Strings awakening from the granite stone
    for idx, p in enumerate((50, 57, 62, 65, 69)):
        t["voice_ooh"].note(int(0.12 * TPQN) + idx * 24, int(2.75 * TPQN), p, 92)
        t["slow_str"].note(int(0.20 * TPQN) + idx * 20, int(2.65 * TPQN), p, 78)
    t["voice_ooh"].expression_arc(int(0.10 * TPQN), int(2.90 * TPQN), 24, 114, 24, 0.48, 22)
    t["slow_str"].expression_arc(int(0.15 * TPQN), int(2.90 * TPQN), 22, 98, 22, 0.50, 20)

    # Distant Choir Aahs luminous glow at peak
    for p in (57, 62, 64, 69):
        t["choir_aah"].note(int(0.65 * TPQN), int(2.15 * TPQN), p, 76)
    t["choir_aah"].expression_arc(int(0.65 * TPQN), int(2.85 * TPQN), 20, 96, 18, 0.46, 18)

    # Noble distant French Horn call (A3 -> D4)
    t["horns"].note(int(0.35 * TPQN), int(0.85 * TPQN), 57, 74)
    t["horns"].note(int(1.20 * TPQN), int(1.65 * TPQN), 62, 82)
    t["horns"].expression_arc(int(0.35 * TPQN), int(2.85 * TPQN), 28, 102, 24, 0.55, 20)

    # Mystical Celtic Harp ascending runic arpeggio
    harp_notes = [50, 57, 62, 64, 65, 69, 74, 76]
    for i, hp in enumerate(harp_notes):
        ht = int((0.18 + i * 0.24) * TPQN)
        t["harp"].note(ht, int(1.8 * TPQN), hp, clamp_midi(66 + i * 3, 56, 92))

    # Gentle piano harmonic shimmer
    t["piano"].pedal_cycle(0, int(3.2 * TPQN))
    t["piano"].note(int(0.90 * TPQN), int(2.0 * TPQN), 69, 54)
    t["piano"].note(int(1.65 * TPQN), int(1.5 * TPQN), 74, 50)

    midi.write(midi_path, min_end_tick=int(4.8 * TPQN))
    return 4.20


# ==============================================================================
# PIECE 5: STINGER VICTORY (~4.5s)
# Bittersweet tragic Solo Cello + Choir Oohs + Harp + Piano
# D minor (Dm -> Gm/D) -> luminous Picardie D major (Dmaj9)!
# ==============================================================================
def compose_stinger_victory(midi_path: Path) -> float:
    bpm = 60.0  # 1 beat = 1.000s
    midi = MidiFile(bpm=bpm, numer=4, denom=4, title="Victory — Picardie Resolution")
    mix = {
        "cello":       (114, 68,  92,  8),
        "contrabass":  (94,  66,  58,  4),
        "strings":     (84,  52,  98, 18),
        "slow_str":    (82,  76, 104, 20),
        "organ":       (68,  64, 108, 12),
        "choir_aah":   (82,  74, 110, 16),
        "voice_ooh":   (98,  54, 114, 18),
        "piano":       (92,  48,  88,  0),
        "harpsichord": (36,  84,  70,  0),
        "harp":        (96,  38,  98,  0),
        "perc":        (40,  64,  88,  0),
        "timpani":     (68,  58,  80,  0),
        "horns":       (84,  44,  98,  6),
        "bells":       (72,  86, 118,  0),
        "tremolo":     (40,  64,  96, 10),
    }
    t = setup_orchestra_tracks(midi, mix)
    rng = random.Random(5050)

    # Phase 1 (0.00s – 1.75s): Bittersweet D minor -> Gm/D sigh
    p1_end = int(1.75 * TPQN)
    p2_start = int(1.75 * TPQN)
    p2_end = int(3.55 * TPQN)

    # Contrabass & quiet Organ D pedal throughout (deep anchoring peace)
    t["contrabass"].note(0, p2_end, 38, 86)
    t["contrabass"].note(p2_start, p2_end - p2_start, 26, 76)  # Warm D1 bloom on Picardie!
    t["contrabass"].expression_arc(0, p2_end, 52, 98, 30, 0.55, 22)

    # Subtle liturgical organ: Dm -> Picardie D major
    for p in (38, 45, 50, 53):
        t["organ"].note(0, p1_end - 25, p, 60)
    for p in (38, 45, 50, 54, 57):  # F#3 Picardie third!
        t["organ"].note(p2_start, p2_end - p2_start, p, 68)
    t["organ"].expression_arc(0, p2_end, 38, 92, 24, 0.56, 22)

    # Strings & Slow Strings: Dm -> Gm/D -> luminous Dmaj (F#!)
    for p in (50, 53, 57):
        t["strings"].note(0, int(0.95 * TPQN), p, 70)
    for p in (50, 55, 58):
        t["strings"].note(int(0.95 * TPQN), int(0.80 * TPQN), p, 74)
    for p in (50, 54, 57, 62):  # Picardie D major!
        t["strings"].note(p2_start, p2_end - p2_start, p, 84)
        t["slow_str"].note(p2_start + 15, p2_end - p2_start - 15, p, 82)
    t["strings"].expression_arc(0, p2_end, 44, 104, 24, 0.58, 24)
    t["slow_str"].expression_arc(p2_start, p2_end, 34, 100, 22, 0.45, 16)

    # Choir Voice Oohs + gentle Choir Aahs blooming on Picardie D major!
    for p in (50, 57, 62):
        t["voice_ooh"].note(0, p1_end - 20, p, 74)
    for p in (54, 57, 62, 66):  # Radiant F#3, A3, D4, F#4!
        t["voice_ooh"].note(p2_start + 12, p2_end - p2_start, p, 88)
        t["choir_aah"].note(p2_start + 45, p2_end - p2_start - 45, p, 76)
    t["voice_ooh"].expression_arc(0, p2_end, 36, 108, 22, 0.58, 24)
    t["choir_aah"].expression_arc(p2_start, p2_end, 20, 94, 18, 0.46, 16)

    # Solo Tragic Cello singing the bittersweet resolution: A3 -> Bb3 -> G3 -> radiant F#4!!
    cello_notes = [
        (0.00, 0.65, 57, 82, -0.5, 44),   # A3
        (0.65, 0.55, 58, 86, -0.5, 48),   # Bb3 (grieving minor sigh)
        (1.20, 0.55, 55, 80,  0.5, 40),   # G3
        (1.75, 1.85, 66, 92, -1.0, 66),   # F#4!! (Bittersweet radiant Picardie major third!)
    ]
    for st_s, dur_s, p, v, scoop, vib in cello_notes:
        st = int(round(st_s * TPQN))
        dur = int(round(dur_s * TPQN)) - 18
        t["cello"].note(st, dur, p, v)
        t["cello"].expression_arc(st, st + dur, max(44, v - 26), min(118, v + 18), 32 if st_s >= 1.7 else v - 20, 0.42, 12)
        t["cello"].vibrato_arc(st, st + dur, delay_frac=0.20, peak_val=vib, end_val=12, steps=8)
        t["cello"].pitch_scoop(st, scoop, slide_ticks=min(110, dur // 4), steps=8)

    # Warm noble French Horn resolution (A3 -> D4)
    t["horns"].note(int(1.20 * TPQN), int(0.55 * TPQN), 57, 68)
    t["horns"].note(p2_start, int(1.75 * TPQN), 62, 76)
    t["horns"].expression_arc(int(1.20 * TPQN), p2_end, 32, 96, 20, 0.45, 16)

    # Tender Dark Felt Piano (warm velocities 48-64, clean pedal changes)
    t["piano"].pedal_cycle(0, p1_end, lift_before=24, press_after=12)
    rolled_chord(t["piano"], 0, int(0.95 * TPQN), [50, 57, 62, 65], 54, rng, roll_step=16)
    rolled_chord(t["piano"], int(0.95 * TPQN), int(0.75 * TPQN), [50, 55, 58, 62], 52, rng, roll_step=14)
    t["piano"].pedal_cycle(p2_start, int(3.85 * TPQN), lift_before=30, press_after=14)
    rolled_chord(t["piano"], p2_start, int(1.90 * TPQN), [50, 57, 62, 66, 69], 60, rng, roll_step=18)
    # Final delicate crystalline high piano pearl (F#5)
    t["piano"].note(int(2.65 * TPQN), int(1.25 * TPQN), 78, 48)

    # Celtic Harp graceful weeping -> luminous Picardie arpeggio
    harp1 = [50, 57, 62, 65, 58, 62, 67]
    for i, hp in enumerate(harp1):
        t["harp"].note(int((0.08 + i * 0.22) * TPQN), int(1.1 * TPQN), hp, clamp_midi(58 + i * 2))
    harp2 = [50, 54, 57, 62, 64, 66, 69, 74]  # Radiant Dadd9 Picardie sweep!
    for i, hp in enumerate(harp2):
        t["harp"].note(int((1.78 + i * 0.16) * TPQN), int(1.6 * TPQN), hp, clamp_midi(64 + i * 3, 58, 90))

    # Faint distant sunlit Bell chime on Picardie arrival
    t["bells"].note(p2_start + 15, int(2.2 * TPQN), 62, 58)

    midi.write(midi_path, min_end_tick=int(5.2 * TPQN))
    return 4.50


# ==============================================================================
# PIECE 6: THEME BOSS PHASE 2 — "Le Glas d'Ys (Phase II)"
# 138 BPM, 3/4 Relentless Tragic Storm Waltz, 40 bars = 52.174s exact seamless loop
# Dark Souls 3 (Soul of Cinder / Abyss Watchers Phase II) x Drowned Cathedral of Ys
#   Act I   (Bars 0..7):   Cataclysmic Phase-2 Eruption in D Harmonic Minor
#   Act II  (Bars 8..23):  Modulating 16-bar Epic (Dm -> Fm -> Gm -> return to Dm!)
#   Act III (Bars 24..39): Full-Orchestra Apothéose & Storm Cadence back to Bar 0!
# ==============================================================================
def compose_boss_phase2(midi_path: Path) -> float:
    bpm = 138.0
    bars_per_cycle = 40
    beats_per_bar = 3
    bar_ticks = beats_per_bar * TPQN              # 1440 ticks = 1.304348s at 138 BPM
    cycle_ticks = bars_per_cycle * bar_ticks      # 57600 ticks
    loop_duration = bars_per_cycle * beats_per_bar * (60.0 / bpm)  # 52.173913s exact!

    midi = MidiFile(bpm=bpm, numer=3, denom=4, title="Le Glas d'Ys (Phase II)")
    # Phase-coherent wide concert-hall mix engineered for blistering 138 BPM 3/4 clarity + cathedral power
    mix = {
        "cello":       (112, 68,  76,  8),
        "contrabass":  (110, 65,  44,  4),
        "strings":     (96,  52,  80, 14),
        "slow_str":    (82,  76,  86, 16),
        "organ":       (98,  64,  96, 12),
        "choir_aah":   (110, 72,  98, 16),
        "voice_ooh":   (96,  54, 100, 16),
        "piano":       (92,  48,  66,  0),
        "harpsichord": (68,  84,  56,  0),
        "harp":        (82,  38,  78,  0),
        "perc":        (108, 64,  70,  0),
        "timpani":     (116, 56,  64,  0),
        "horns":       (112, 44,  84,  6),
        "bells":       (102, 86, 114,  0),
        "tremolo":     (82,  62,  84, 10),
    }
    t = setup_orchestra_tracks(midi, mix)

    # Full modulating chord table spanning D Minor, F Minor, and G Minor!
    CHORD_DB: Dict[str, dict] = {
        "Dm": {
            "root": 38, "sub": 26, "timp": 38, "bell": 62,
            "organ": [26, 38, 45, 50, 53, 57],
            "str": [50, 53, 57, 62],
            "choir_lo": [38, 45, 50],
            "choir_hi": [53, 57, 62],
            "horns": [50, 57, 62],
            "arp": [50, 53, 57, 62, 57, 53],
            "hpsi": [62, 65, 69, 74, 69, 65, 62, 65, 69, 74, 72, 69],
        },
        "Bb": {
            "root": 34, "sub": 34, "timp": 34, "bell": 58,
            "organ": [34, 46, 50, 53, 58, 62],
            "str": [46, 50, 53, 58],
            "choir_lo": [34, 46, 50],
            "choir_hi": [53, 58, 62],
            "horns": [46, 53, 58],
            "arp": [46, 50, 53, 58, 53, 50],
            "hpsi": [62, 65, 70, 74, 70, 65, 62, 65, 70, 74, 70, 69],
        },
        "Gm": {
            "root": 31, "sub": 31, "timp": 31, "bell": 67,
            "organ": [31, 43, 50, 55, 58, 62],
            "str": [43, 50, 55, 58],
            "choir_lo": [43, 50, 55],
            "choir_hi": [55, 58, 62],
            "horns": [50, 55, 58],
            "arp": [43, 46, 50, 55, 58, 55],
            "hpsi": [67, 70, 74, 79, 74, 70, 67, 70, 74, 77, 74, 70],
        },
        "A7": {
            "root": 33, "sub": 33, "timp": 33, "bell": 69,
            "organ": [33, 45, 52, 55, 61, 64],
            "str": [45, 49, 52, 55],
            "choir_lo": [45, 49, 52],
            "choir_hi": [52, 55, 61],
            "horns": [45, 52, 57],
            "arp": [45, 49, 52, 55, 61, 55],
            "hpsi": [64, 67, 69, 73, 76, 73, 69, 73, 76, 79, 76, 73],
        },
        "A7sus4": {
            "root": 33, "sub": 33, "timp": 33, "bell": 62,
            "organ": [33, 45, 50, 52, 55, 57],
            "str": [45, 50, 52, 55],
            "choir_lo": [45, 50, 52],
            "choir_hi": [50, 55, 62],
            "horns": [45, 50, 57],
            "arp": [45, 50, 52, 55, 57, 55],
            "hpsi": [64, 67, 69, 74, 76, 74, 69, 74, 76, 79, 76, 74],
        },
        "Eb/D": {
            "root": 38, "sub": 26, "timp": 38, "bell": 63,
            "organ": [26, 38, 46, 51, 55, 58],
            "str": [51, 55, 58, 63],
            "choir_lo": [38, 46, 51],
            "choir_hi": [55, 58, 63],
            "horns": [51, 55, 58],
            "arp": [38, 46, 51, 55, 58, 55],
            "hpsi": [63, 67, 70, 75, 70, 67, 63, 67, 70, 75, 70, 67],
        },
        "Eø7": {
            "root": 40, "sub": 28, "timp": 40, "bell": 64,
            "organ": [28, 40, 46, 52, 55, 58],
            "str": [46, 52, 55, 58],
            "choir_lo": [40, 46, 52],
            "choir_hi": [52, 58, 62],
            "horns": [52, 55, 58],
            "arp": [40, 46, 52, 55, 58, 55],
            "hpsi": [64, 67, 70, 74, 76, 74, 70, 67, 64, 70, 74, 70],
        },
        # --- F MINOR MODULATION BLOCK (Fm -> Db -> Bbm -> C7) ---
        "Fm": {
            "root": 41, "sub": 29, "timp": 41, "bell": 65,
            "organ": [29, 41, 48, 53, 56, 60],
            "str": [48, 53, 56, 60],
            "choir_lo": [41, 48, 53],
            "choir_hi": [56, 60, 65],
            "horns": [53, 56, 60],
            "arp": [41, 48, 53, 56, 60, 56],
            "hpsi": [65, 68, 72, 77, 72, 68, 65, 68, 72, 77, 75, 72],
        },
        "Db": {
            "root": 37, "sub": 37, "timp": 37, "bell": 61,
            "organ": [37, 44, 49, 53, 56, 61],
            "str": [49, 53, 56, 61],
            "choir_lo": [37, 44, 49],
            "choir_hi": [56, 61, 65],
            "horns": [49, 56, 61],
            "arp": [37, 44, 49, 53, 56, 53],
            "hpsi": [65, 68, 73, 77, 73, 68, 65, 68, 73, 77, 73, 72],
        },
        "Bbm": {
            "root": 34, "sub": 34, "timp": 34, "bell": 58,
            "organ": [34, 46, 53, 58, 61],
            "str": [46, 49, 53, 58],
            "choir_lo": [34, 46, 49],
            "choir_hi": [53, 58, 61],
            "horns": [49, 53, 58],
            "arp": [46, 49, 53, 58, 61, 58],
            "hpsi": [65, 70, 73, 77, 73, 70, 65, 70, 73, 77, 73, 70],
        },
        "C7": {
            "root": 36, "sub": 36, "timp": 36, "bell": 60,
            "organ": [36, 48, 52, 55, 58, 64],
            "str": [48, 52, 55, 58],
            "choir_lo": [36, 48, 52],
            "choir_hi": [55, 58, 64],
            "horns": [48, 55, 60],
            "arp": [48, 52, 55, 58, 64, 58],
            "hpsi": [67, 70, 72, 76, 79, 76, 72, 76, 79, 82, 79, 76],
        },
        # --- G MINOR MODULATION BLOCK (Gm -> Eb -> Cm -> D7) ---
        "Eb": {
            "root": 39, "sub": 27, "timp": 39, "bell": 63,
            "organ": [27, 39, 46, 51, 55, 58],
            "str": [46, 51, 55, 58],
            "choir_lo": [39, 46, 55],
            "choir_hi": [55, 58, 63],
            "horns": [51, 55, 63],
            "arp": [39, 46, 51, 55, 58, 55],
            "hpsi": [63, 67, 70, 75, 79, 75, 70, 67, 63, 70, 75, 70],
        },
        "Cm": {
            "root": 36, "sub": 36, "timp": 36, "bell": 60,
            "organ": [36, 48, 51, 55, 60, 63],
            "str": [48, 51, 55, 60],
            "choir_lo": [36, 48, 51],
            "choir_hi": [55, 60, 63],
            "horns": [51, 55, 60],
            "arp": [48, 51, 55, 60, 63, 60],
            "hpsi": [67, 72, 75, 79, 75, 72, 67, 72, 75, 79, 75, 72],
        },
        "D7": {
            "root": 38, "sub": 26, "timp": 38, "bell": 62,
            "organ": [26, 38, 45, 50, 54, 57, 60],
            "str": [45, 50, 54, 60],
            "choir_lo": [38, 45, 54],
            "choir_hi": [54, 57, 60],
            "horns": [50, 54, 57],
            "arp": [45, 50, 54, 57, 60, 57],
            "hpsi": [66, 69, 72, 74, 78, 74, 72, 69, 66, 72, 74, 78],
        },
    }

    # 40-bar progression:
    #   Bars  0..7:  Cataclysmic Phase-2 Eruption (Dm)
    #   Bars  8..23: Modulating Core (Dm -> Fm -> Gm -> return to Dm!)
    #   Bars 24..39: Full-Orchestra Apothéose (Dm -> Fm -> Gm -> return to Dm!)
    progression = [
        # Act I (0-7): Eruption in D Minor
        "Dm", "Bb", "Gm", "A7",
        "Dm", "Eb/D", "Eø7", "A7",
        # Act II (8-23): Exact Modulating 16-Bar Journey (Dm -> Fm -> Gm -> Dm!)
        "Dm", "Bb", "Gm", "A7",
        "Fm", "Db", "Bbm", "C7",
        "Gm", "Eb", "Cm", "D7",
        "Bb", "Gm", "A7sus4", "A7",
        # Act III (24-39): Colossal Apothéose & Turnaround back to Bar 0
        "Dm", "Bb", "Gm", "A7",
        "Fm", "Db", "Bbm", "C7",
        "Gm", "Eb", "Cm", "D7",
        "Bb", "Gm", "A7sus4", "A7",
    ]
    assert len(progression) == bars_per_cycle

    # Soaring Tragic Soprano Choir + Octave-Lower Solo Cello + Horn Heroic Lead:
    # (bar_idx, beat_in_bar, dur_beats, soprano_pitch, vel, double_cello, double_horn)
    lead_melody: List[Tuple[int, float, float, int, int, bool, bool]] = [
        # Act I (0-7): Immediate desperate Boss Phase-2 cry!
        (0,  0.0, 2.5, 69, 102, True,  True),   # A4
        (1,  0.0, 2.0, 70, 104, True,  True),   # Bb4
        (1,  2.0, 1.0, 69, 96,  True,  False),  # A4
        (2,  0.0, 2.0, 67, 102, True,  True),   # G4
        (2,  2.0, 1.0, 65, 96,  True,  False),  # F4
        (3,  0.0, 2.7, 64, 104, True,  True),   # E4
        (4,  0.0, 2.5, 74, 108, True,  True),   # D5!
        (5,  0.0, 2.5, 75, 110, True,  True),   # Eb5 Phrygian tear!
        (6,  0.0, 1.8, 70, 106, True,  True),   # Bb4 over Eø7
        (6,  2.0, 1.0, 67, 98,  True,  False),  # G4
        (7,  0.0, 2.0, 69, 108, True,  True),   # A4
        (7,  2.0, 0.9, 73, 110, True,  True),   # C#5 -> launches Act II!

        # Act II — Dm (8-11)
        (8,  0.0, 2.6, 74, 108, True,  True),   # D5
        (9,  0.0, 2.0, 70, 106, True,  True),   # Bb4
        (9,  2.0, 1.0, 74, 102, True,  False),  # D5
        (10, 0.0, 2.0, 74, 108, True,  True),   # D5
        (10, 2.0, 1.0, 70, 100, True,  False),  # Bb4
        (11, 0.0, 2.7, 69, 108, True,  True),   # A4 -> pivots up a m3 to Fm!

        # Act II — F MINOR MODULATION (12-15: Fm -> Db -> Bbm -> C7!)
        (12, 0.0, 2.6, 72, 112, True,  True),   # C5 (lifted tragic Fm!)
        (13, 0.0, 2.0, 73, 114, True,  True),   # Db5
        (13, 2.0, 1.0, 72, 106, True,  False),  # C5
        (14, 0.0, 2.0, 70, 112, True,  True),   # Bb4
        (14, 2.0, 1.0, 73, 110, True,  False),  # Db5
        (15, 0.0, 2.7, 72, 114, True,  True),   # C5 -> surges up to Gm!

        # Act II — G MINOR MODULATION (16-19: Gm -> Eb -> Cm -> D7!)
        (16, 0.0, 2.6, 74, 116, True,  True),   # D5
        (17, 0.0, 2.0, 75, 118, True,  True),   # Eb5!
        (17, 2.0, 1.0, 74, 110, True,  False),  # D5
        (18, 0.0, 2.0, 72, 116, True,  True),   # C5
        (18, 2.0, 1.0, 75, 114, True,  False),  # Eb5
        (19, 0.0, 2.0, 74, 116, True,  True),   # D5
        (19, 2.0, 0.9, 78, 114, True,  False),  # F#5 piercing leading tone!

        # Act II — RETURN TO D MINOR (20-23: Bb -> Gm -> A7sus4 -> A7!)
        (20, 0.0, 2.6, 74, 114, True,  True),   # D5 (deceptive Bb grief!)
        (21, 0.0, 2.6, 70, 110, True,  True),   # Bb4
        (22, 0.0, 2.8, 74, 112, True,  True),   # D5 suspended over A7sus4!
        (23, 0.0, 2.0, 73, 114, True,  True),   # C#5 resolving over A7!
        (23, 2.0, 0.9, 76, 116, True,  True),   # E5 -> erupts into Act III Apothéose!

        # Act III — APOTHÉOSE Dm (24-27)
        (24, 0.0, 2.0, 77, 120, True,  True),   # F5!!
        (24, 2.0, 1.0, 74, 112, True,  False),  # D5
        (25, 0.0, 2.0, 77, 120, True,  True),   # F5
        (25, 2.0, 1.0, 74, 112, True,  False),  # D5
        (26, 0.0, 2.0, 79, 122, True,  True),   # G5!! (Apex!)
        (26, 2.0, 1.0, 77, 114, True,  False),  # F5
        (27, 0.0, 2.7, 76, 118, True,  True),   # E5

        # Act III — APOTHÉOSE F MINOR (28-31: Fm -> Db -> Bbm -> C7!)
        (28, 0.0, 2.6, 77, 122, True,  True),   # F5!
        (29, 0.0, 2.0, 77, 120, True,  True),   # F5 over Db
        (29, 2.0, 1.0, 75, 114, True,  False),  # Eb5 passing
        (30, 0.0, 2.0, 73, 118, True,  True),   # Db5 over Bbm
        (30, 2.0, 1.0, 77, 118, True,  True),   # F5
        (31, 0.0, 2.7, 76, 120, True,  True),   # E5 (searing C7 leading tone!)

        # Act III — APOTHÉOSE G MINOR (32-35: Gm -> Eb -> Cm -> D7!)
        (32, 0.0, 2.6, 79, 124, True,  True),   # G5!! (Transcendent Soulsborne peak!)
        (33, 0.0, 2.0, 79, 122, True,  True),   # G5 over Eb
        (33, 2.0, 1.0, 75, 114, True,  False),  # Eb5
        (34, 0.0, 2.0, 75, 120, True,  True),   # Eb5 over Cm
        (34, 2.0, 1.0, 79, 122, True,  True),   # G5
        (35, 0.0, 2.7, 78, 122, True,  True),   # F#5!! (Cataclysmic D7!)

        # Act III — TRAGIC RETURN & STORM CADENCE BACK TO BAR 0 (36-39: Bb -> Gm -> A7sus4 -> A7!)
        (36, 0.0, 2.6, 77, 120, True,  True),   # F5 over Bb
        (37, 0.0, 2.6, 74, 116, True,  True),   # D5 over Gm
        (38, 0.0, 2.8, 74, 118, True,  True),   # D5 suspended agony over A7sus4!
        (39, 0.0, 2.0, 73, 120, True,  True),   # C#5 resolving over A7!
        (39, 2.0, 0.9, 69, 114, True,  True),   # A4 -> launches seamlessly into Bar 0!
    ]

    # Render 2 full cycles + 2 extra lead-in bars of cycle 3 for sample-exact seamless wrap
    total_bars = bars_per_cycle * 2 + 2

    for abs_bar in range(total_bars):
        b = abs_bar % bars_per_cycle
        rng = random.Random(6000 + b * 53)
        bar_start = abs_bar * bar_ticks
        bar_end = bar_start + bar_ticks
        cname = progression[b]
        ch = CHORD_DB[cname]

        is_act1 = b < 8
        is_act2 = 8 <= b < 24
        is_act3 = b >= 24

        # Rising intensity across Acts I -> II -> III, with surging key-change lifts!
        intensity = 0.94 if is_act1 else (1.02 if is_act2 else 1.12)
        if b in (12, 16, 24, 28, 32, 38, 39):
            intensity = min(1.16, intensity + 0.06)

        # 1. RELENTLESS TIMPANI + ORCHESTRA KIT GRAN CASSA & CRASH CYMBALS (3/4 Storm Waltz!)
        t_vel = clamp_midi(104 * min(1.12, intensity))
        t["timpani"].note(bar_start, TPQN, ch["timp"], t_vel)
        t["perc"].note(bar_start, TPQN, 36, clamp_midi(102 * min(1.12, intensity)))  # Gran Cassa

        # Fierce 3/4 beat 2 + 2.5 + 3 storm accents
        t["timpani"].note(bar_start + TPQN * 2, TPQN // 2, ch["timp"], clamp_midi(82 * intensity))
        t["perc"].note(bar_start + TPQN * 2, TPQN // 2, 36, clamp_midi(76 * intensity))
        if is_act3 or b % 2 == 1:
            fifth = ch["timp"] + (7 if ch["timp"] <= 36 else -5)
            t["timpani"].note(bar_start + int(TPQN * 2.5), TPQN // 2, fifth, clamp_midi(88 * intensity))

        # Thunderous Timpani + Orchestral Snare rolls driving every 4-bar modulation & cadence!
        if b in (3, 7, 11, 15, 19, 23, 27, 31, 35, 39):
            roll_steps = 12
            for rs in range(roll_steps):
                rt = bar_start + int(rs * (bar_ticks / roll_steps))
                rv = clamp_midi(56 + rs * 6, 52, 124)
                t["timpani"].note(rt, int(bar_ticks / roll_steps) - 10, ch["timp"], rv)
            if b in (7, 15, 19, 23, 31, 35, 39):
                for rs in range(6, 12):
                    rt = bar_start + int(rs * (bar_ticks / 12))
                    t["perc"].note(rt, 85, 38, clamp_midi(48 + (rs - 6) * 10, 44, 102))

        # Symphonic Crash Cymbal (Orchcrash note 59) on every phrase & modulation eruption!
        if b in (0, 4, 8, 12, 16, 20, 24, 28, 32, 36):
            cym_vel = 110 if is_act3 else (98 if is_act2 else 94)
            t["perc"].note(bar_start, bar_ticks, 59, cym_vel)

        # 2. CONTRABASS — Massive bowed storm foundation (D1..F2)
        cb_vel = clamp_midi(98 * min(1.10, intensity))
        t["contrabass"].note(bar_start, int(TPQN * 1.45), ch["root"], cb_vel)
        t["contrabass"].note(bar_start + 8, int(TPQN * 1.40), ch["sub"], clamp_midi(cb_vel * 0.88))
        t["contrabass"].note(bar_start + int(TPQN * 1.5), int(TPQN * 0.90), ch["root"], clamp_midi(cb_vel * 0.82))
        t["contrabass"].note(bar_start + int(TPQN * 2.5), int(TPQN * 0.45), ch["root"], clamp_midi(cb_vel * 0.90))
        t["contrabass"].expression_arc(bar_start, bar_end - 40, 76, clamp_midi(116 * min(1.06, intensity)), 82, 0.35, 10)

        # 3. FULL CATHEDRAL PIPE ORGAN — Fortissimo pedal & dark gothic chords!
        org_vel = clamp_midi(80 * min(1.10, intensity))
        for idx, p in enumerate(ch["organ"]):
            t["organ"].note(bar_start + idx * 4, bar_ticks - 42, p, clamp_midi(org_vel - idx * 2))
        t["organ"].expression_arc(
            bar_start, bar_end - 38,
            start_val=clamp_midi(66 * intensity),
            peak_val=clamp_midi(114 * min(1.08, intensity)),
            end_val=clamp_midi(72 * intensity),
            peak_pos=0.38, steps=12,
        )

        # 4. GRAND PIANO — Pounding Gothic bass octaves & dark resonant chords
        t["piano"].pedal_cycle(bar_start, bar_end, lift_before=24, press_after=12)
        p_vel = clamp_midi(78 * min(1.10, intensity))
        t["piano"].note(bar_start + rng.randint(0, 5), int(TPQN * 1.3), ch["root"], p_vel)
        t["piano"].note(bar_start + rng.randint(2, 7), int(TPQN * 1.3), ch["root"] + 12, clamp_midi(p_vel - 6))
        rolled_chord(t["piano"], bar_start + TPQN, int(TPQN * 0.85), ch["str"][:3], clamp_midi(62 * intensity), rng, roll_step=6)
        rolled_chord(t["piano"], bar_start + TPQN * 2, int(TPQN * 0.85), ch["str"][1:], clamp_midi(68 * intensity), rng, roll_step=6)

        # 5. MARCATO STRINGS + SLOW STRINGS + HIGH TREMOLO STRINGS
        arp = ch["arp"]
        for i, _ap in enumerate(arp):
            st = bar_start + i * (TPQN // 2) + rng.randint(-4, 4)
            # Relentless bowed 3/4 storm accents (beats 1, 2, 2.5, 3)
            if i in (0, 2, 3, 4):
                bow_dur = int(TPQN * (0.85 if i == 0 else 0.42))
                bow_v = clamp_midi((82 if i == 0 else 68) * intensity, 52, 114)
                for s_idx, sp in enumerate(ch["str"]):
                    t["strings"].note(max(0, st + s_idx * 4), bow_dur, sp, clamp_midi(bow_v - s_idx * 2))
        for s_idx, sp in enumerate(ch["str"]):
            t["slow_str"].note(bar_start + s_idx * 8, bar_ticks - 48, sp + 12, clamp_midi(78 * intensity))
        t["strings"].expression_arc(
            bar_start, bar_end - 42,
            start_val=clamp_midi(72 * intensity),
            peak_val=clamp_midi(116 * min(1.08, intensity)),
            end_val=clamp_midi(78 * intensity),
            peak_pos=0.42, steps=12,
        )
        t["slow_str"].expression_arc(
            bar_start, bar_end - 42,
            start_val=56, peak_val=clamp_midi(106 * min(1.08, intensity)), end_val=62, peak_pos=0.48, steps=12,
        )

        # Urgent high Tremolo Strings storm tension throughout Phase II!
        tr_pitch = ch["str"][-1] + 12
        if tr_pitch <= 84:
            t["tremolo"].note(bar_start, bar_ticks - 38, tr_pitch, clamp_midi(74 * intensity))
            t["tremolo"].expression_arc(
                bar_start, bar_end - 38,
                start_val=44, peak_val=clamp_midi(102 * min(1.08, intensity)), end_val=52, peak_pos=0.62, steps=10,
            )

        # 6. BLISTERING 16TH-NOTE BAROQUE HARPSICHORD ARPEGGIOS (12 sixteenths per 3/4 bar!)
        hpsi = ch["hpsi"]
        for i, hp in enumerate(hpsi):
            ht = bar_start + i * (TPQN // 4) + rng.randint(-3, 4)
            accent = 1.15 if i in (0, 4, 8) else 0.90
            hv = clamp_midi(60 * intensity * accent + rng.randint(-3, 3), 42, 88)
            t["harpsichord"].note(max(0, ht), int(TPQN * 0.22), hp, hv)

        # 7. DOUBLE-LAYERED GOTHIC CHOIR (SATB Choir Aahs + Ghostly Voice Oohs!)
        ooh_v = clamp_midi(82 * min(1.10, intensity))
        for idx, p in enumerate(ch["choir_lo"]):
            t["voice_ooh"].note(bar_start + idx * 8, bar_ticks - 55, p, ooh_v)
        # In Act III Apothéose, Voice Oohs also doubles the upper angelic veil!
        if is_act3:
            for idx, p in enumerate(ch["choir_hi"]):
                t["voice_ooh"].note(bar_start + 12 + idx * 10, bar_ticks - 65, p, clamp_midi(ooh_v * 0.85))
        t["voice_ooh"].expression_arc(
            bar_start, bar_end - 50,
            start_val=54, peak_val=clamp_midi(108 * min(1.08, intensity)), end_val=60, peak_pos=0.45, steps=14,
        )

        ch_v = clamp_midi((80 if is_act1 else (90 if is_act2 else 100)))
        for idx, p in enumerate(ch["choir_hi"]):
            t["choir_aah"].note(bar_start + 10 + idx * 10, bar_ticks - 70, p, ch_v)
        t["choir_aah"].expression_arc(
            bar_start, bar_end - 65,
            start_val=54, peak_val=clamp_midi(116 if is_act3 else 104), end_val=62, peak_pos=0.44, steps=14,
        )

        # 8. HEROIC TRAGIC FRENCH HORNS — Full brass wall on every phrase!
        hv = clamp_midi(92 * min(1.10, intensity))
        for idx, p in enumerate(ch["horns"]):
            t["horns"].note(bar_start + idx * 6, bar_ticks - 60, p, clamp_midi(hv - idx * 3))
        t["horns"].expression_arc(
            bar_start, bar_end - 55,
            start_val=58, peak_val=clamp_midi(118 if is_act3 else 108), end_val=64, peak_pos=0.42, steps=12,
        )

        # 9. ORCHESTRAL HARP — Dramatic storm glissandos on key modulations & Apothéose downbeats!
        if b in (0, 8, 12, 16, 20, 24, 28, 32, 36):
            gliss = [ch["root"] + 12] + ch["str"] + [ch["str"][0] + 12, ch["str"][1] + 12]
            for gi, gp in enumerate(gliss):
                t["harp"].note(bar_start + gi * 32, TPQN * 2, gp, clamp_midi(76 + gi * 4, 64, 106))

        # 10. TOLLING BRONZE BELL OF YS — Striking solemnly on every key phrase & modulation!
        if b in (0, 4, 8, 12, 16, 20, 24, 28, 32, 36):
            bell_p = ch["bell"]
            bv = 104 if is_act3 else (96 if is_act2 else 92)
            t["bells"].note(bar_start, bar_ticks * 2 - 60, bell_p, bv)
            t["bells"].note(bar_start + 10, bar_ticks * 2 - 60, bell_p - 12, bv - 14)

    # Write Soaring Tragic Lead (Soprano Choir + Octave-Lower Solo Cello + Heroic French Horn Doubling)
    max_tick = total_bars * bar_ticks
    for cycle_idx in range(3):
        base = cycle_idx * cycle_ticks
        for bar_i, beat_in, dur_b, pitch, vel, dbl_cello, dbl_horn in lead_melody:
            st = base + bar_i * bar_ticks + int(round(beat_in * TPQN))
            if st >= max_tick:
                continue
            dur = max(60, int(round(dur_b * TPQN)) - 24)
            # Soaring Soprano Choir lead
            t["choir_aah"].note(st, dur, pitch, min(126, vel + 2))
            # Passionate Solo Cello singing one octave lower with expressive CC11 & delayed vibrato
            if dbl_cello:
                c_pitch = pitch - 12
                t["cello"].note(st, dur, c_pitch, clamp_midi(vel - 2))
                t["cello"].expression_arc(
                    st, st + dur,
                    start_val=max(58, vel - 22),
                    peak_val=min(126, vel + 12),
                    end_val=max(52, vel - 26),
                    peak_pos=0.40, steps=10,
                )
                if dur_b >= 1.5:
                    t["cello"].vibrato_arc(st, st + dur, delay_frac=0.16, peak_val=70, end_val=18, steps=8)
                else:
                    t["cello"].cc(st, 1, 24)
            # Heroic French Horn soaring counter-doubling (skip duplicate chord tone)
            if dbl_horn:
                h_pitch = pitch - 12
                chord_horns = CHORD_DB[progression[bar_i]]["horns"]
                if h_pitch not in chord_horns:
                    t["horns"].note(st + 6, dur, h_pitch, clamp_midi(vel - 10))

    midi.write(midi_path, min_end_tick=max_tick + TPQN * 4)
    return loop_duration


# ==============================================================================
# FLUIDSYNTH RENDERING + FFMPEG CATHEDRAL MASTERING + SAMPLE-EXACT LOOP WRAP
# ==============================================================================
def run_cmd(cmd: List[str], desc: str) -> subprocess.CompletedProcess:
    proc = subprocess.run(cmd, text=True, capture_output=True)
    if proc.returncode != 0:
        print(f"[ERROR] {desc} failed (exit {proc.returncode}):", file=sys.stderr)
        print("CMD:", " ".join(cmd), file=sys.stderr)
        print("STDERR:", proc.stderr[-2000:], file=sys.stderr)
        sys.exit(1)
    return proc


def render_fluidsynth(
    midi_path: Path,
    raw_wav: Path,
    gain: float = 0.50,
    reverb_room: float = 0.86,
    reverb_level: float = 0.70,
) -> None:
    """Render MIDI via FluidSynth with FluidR3_GM into 32-bit float stereo WAV (zero internal clipping)."""
    cmd = [
        "fluidsynth",
        "-ni",
        "-T", "wav",
        "-O", "float",
        "-r", str(SAMPLE_RATE),
        "-g", f"{gain:.2f}",
        "-R", "1",
        "-C", "1",
        "-o", "synth.polyphony=512",
        "-o", f"synth.reverb.room-size={reverb_room}",
        "-o", "synth.reverb.damp=0.42",
        "-o", "synth.reverb.width=0.90",
        "-o", f"synth.reverb.level={reverb_level}",
        "-o", "synth.chorus.depth=3.2",
        "-o", "synth.chorus.level=0.55",
        "-o", "synth.chorus.speed=0.22",
        "-F", str(raw_wav),
        str(SOUNDFONT_PATH),
        str(midi_path),
    ]
    run_cmd(cmd, f"FluidSynth render {midi_path.name}")


def cathedral_filter_chain(style: str) -> str:
    """
    Lush dark cathedral studio mastering EQ + acoustic stone reflections.
    Applies -6 dB headroom before `aecho` so 32-bit PCM intermediate files NEVER clip,
    and places `aecho` BEFORE dark stone EQ & silky top rolloff so reverb tails sound
    warm, organic, and medieval-cathedral smooth (never bright or synthetic).
    """
    if style == "exploration":
        echo = "aecho=0.84:0.86:48|112|195:0.24|0.17|0.10"
        warmth = "equalizer=f=95:t=q:w=1.1:g=2.6"
        cut_mud = "equalizer=f=265:t=q:w=1.3:g=-1.2"
        tame_harsh = "equalizer=f=3450:t=q:w=1.2:g=-2.5"
        top_roll = "lowpass=f=11000:p=1"
        width = "extrastereo=m=1.12"
    elif style == "battle":
        echo = "aecho=0.88:0.86:42|96|168:0.18|0.12|0.07"
        warmth = "equalizer=f=92:t=q:w=1.1:g=2.5"
        cut_mud = "equalizer=f=255:t=q:w=1.4:g=-1.5"
        tame_harsh = "equalizer=f=3500:t=q:w=1.2:g=-2.3"
        top_roll = "lowpass=f=11500:p=1"
        width = "extrastereo=m=1.10"
    elif style == "boss_phase2":
        echo = "aecho=0.87:0.86:40|92|160:0.17|0.12|0.07"
        warmth = "equalizer=f=88:t=q:w=1.1:g=2.7"
        cut_mud = "equalizer=f=255:t=q:w=1.4:g=-1.6"
        tame_harsh = "equalizer=f=3500:t=q:w=1.2:g=-2.4"
        top_roll = "lowpass=f=11600:p=1"
        width = "extrastereo=m=1.08"
    else:  # stingers
        echo = "aecho=0.85:0.86:46|108|185:0.22|0.15|0.09"
        warmth = "equalizer=f=95:t=q:w=1.1:g=2.5"
        cut_mud = "equalizer=f=260:t=q:w=1.3:g=-1.2"
        tame_harsh = "equalizer=f=3500:t=q:w=1.2:g=-2.2"
        top_roll = "lowpass=f=11400:p=1"
        width = "extrastereo=m=1.10"

    return ",".join(["volume=-6dB", "highpass=f=28", echo, warmth, cut_mud, tame_harsh, top_roll, width])


def measure_loudness_and_peak(wav_path: Path) -> Tuple[float, float, float]:
    """Return (integrated_LUFS, true_peak_dBTP, sample_peak_dBFS)."""
    cmd = [
        "ffmpeg", "-hide_banner", "-y", "-i", str(wav_path),
        "-af", "loudnorm=I=-15:TP=-1.5:LRA=11:print_format=json",
        "-f", "null", "-",
    ]
    proc = run_cmd(cmd, f"Measure loudness {wav_path.name}")
    stderr = proc.stderr
    start = stderr.rfind("{")
    end = stderr.rfind("}")
    if start == -1 or end == -1:
        raise RuntimeError(f"Could not parse loudnorm JSON from ffmpeg output:\n{stderr[-1000:]}")
    info = json.loads(stderr[start : end + 1])

    vdet = run_cmd(
        ["ffmpeg", "-hide_banner", "-i", str(wav_path), "-af", "volumedetect", "-f", "null", "-"],
        f"volumedetect {wav_path.name}",
    )
    max_v = -20.0
    for line in vdet.stderr.splitlines():
        if "max_volume:" in line:
            max_v = float(line.split("max_volume:")[1].strip().split()[0])
    return float(info["input_i"]), float(info["input_tp"]), max_v


def slice_and_wrap_seamless_loop(
    processed_wav_s32: Path,
    wrapped_wav_s32: Path,
    loop_duration_sec: float,
    crossfade_ms: float = 40.0,
) -> float:
    """
    Extract the SECOND full repeat [L, 2*L] from a rendered 32-bit PCM stereo WAV,
    and apply a sample-exact Hann crossfade wrap using the continuation tail past 2*L
    so sample (L-1) flows continuously into sample 0 with ZERO click or reverb drop!
    Returns the max absolute sample jump across the loop seam (in dBFS).
    """
    loop_frames = int(round(loop_duration_sec * SAMPLE_RATE))
    fade_frames = int(round((crossfade_ms / 1000.0) * SAMPLE_RATE))

    with wave.open(str(processed_wav_s32), "rb") as wf:
        nch = wf.getnchannels()
        sampwidth = wf.getsampwidth()
        sr = wf.getframerate()
        nframes = wf.getnframes()
        assert nch == 2 and sampwidth == 4 and sr == SAMPLE_RATE, (nch, sampwidth, sr)
        if nframes < loop_frames * 2 + fade_frames:
            raise RuntimeError(
                f"WAV too short ({nframes} frames) for 2x loop ({loop_frames*2}) + fade ({fade_frames})"
            )
        raw = wf.readframes(nframes)

    samples = array.array("i")
    samples.frombytes(raw)

    # Extract cycle 2: frames [loop_frames : 2 * loop_frames]
    start_idx = loop_frames * 2
    end_idx = (loop_frames * 2) * 2
    out = array.array("i", samples[start_idx:end_idx])

    # Continuation right past 2*L (same Bar 1 notes + Bar N reverb tail!)
    cont_start = end_idx
    for k in range(fade_frames):
        t = k / max(1, fade_frames - 1)
        # Raised-cosine (Hann) linear-amplitude crossfade: w_cont + w_loop == 1.0 everywhere!
        w_cont = 0.5 * (1.0 + math.cos(math.pi * t))
        w_loop = 1.0 - w_cont
        for c in range(2):
            idx = k * 2 + c
            blended = w_cont * samples[cont_start + idx] + w_loop * out[idx]
            out[idx] = max(-2147483647, min(2147483647, int(round(blended))))

    # Measure sample discontinuity across loop boundary (last frame -> first frame)
    seam_jump = max(abs(out[0] - out[-2]), abs(out[1] - out[-1])) / 2147483647.0
    seam_db = 20.0 * math.log10(max(1e-9, seam_jump))

    with wave.open(str(wrapped_wav_s32), "wb") as wf:
        wf.setnchannels(2)
        wf.setsampwidth(4)
        wf.setframerate(SAMPLE_RATE)
        wf.writeframes(out.tobytes())

    return seam_db


def master_loop_track(
    name: str,
    midi_path: Path,
    output_mp3: Path,
    loop_duration_sec: float,
    style: str,
    target_lufs: float,
    synth_gain: float,
    bitrate: str,
    tmp_dir: Path,
) -> None:
    raw_wav = tmp_dir / f"{name}_raw.wav"
    cathedral_wav = tmp_dir / f"{name}_cathedral.wav"
    wrapped_wav = tmp_dir / f"{name}_wrapped.wav"

    reverb_room = 0.88 if style == "exploration" else 0.80
    reverb_level = 0.74 if style == "exploration" else 0.62
    render_fluidsynth(midi_path, raw_wav, gain=synth_gain, reverb_room=reverb_room, reverb_level=reverb_level)

    # Apply cathedral acoustic reflections & tonal shaping BEFORE slicing so tails wrap seamlessly!
    run_cmd(
        [
            "ffmpeg", "-hide_banner", "-y", "-i", str(raw_wav),
            "-af", cathedral_filter_chain(style),
            "-ar", str(SAMPLE_RATE), "-ac", "2", "-c:a", "pcm_s32le",
            str(cathedral_wav),
        ],
        f"Cathedral EQ/reverb {name}",
    )

    seam_db = slice_and_wrap_seamless_loop(cathedral_wav, wrapped_wav, loop_duration_sec, crossfade_ms=40.0)
    in_lufs, in_tp, in_max = measure_loudness_and_peak(wrapped_wav)
    # Target lush integrated LUFS while ensuring peak sits cleanly right near -1.5 dBFS (gentle <=2.6 dB peak limiting)
    lufs_gain = target_lufs - in_lufs
    peak_gain = (-1.6 - in_max) + 1.8
    gain_db = min(lufs_gain, peak_gain + 1.0)
    # Also ensure peak actually reaches near -1.6 dBFS if track is super dynamic
    if in_max + gain_db < -2.2:
        gain_db = -1.6 - in_max

    # Constant linear gain + transparent lookahead limiter (0.835 ≈ -1.57 dBFS) -> zero gain drift across loop seam!
    master_af = f"volume={gain_db:.2f}dB,alimiter=level_in=1:level_out=1:limit=0.835:attack=5:release=85:level=false"
    run_cmd(
        [
            "ffmpeg", "-hide_banner", "-y", "-i", str(wrapped_wav),
            "-af", master_af,
            "-ar", str(SAMPLE_RATE), "-ac", "2",
            "-c:a", "libmp3lame", "-b:a", bitrate, "-write_xing", "1",
            str(output_mp3),
        ],
        f"Master & encode {output_mp3.name}",
    )
    print(
        f"  [{name}] pre-master={in_lufs:.1f} LUFS / peak={in_max:.1f} dBFS | gain={gain_db:+.2f} dB | "
        f"seam_delta={seam_db:.1f} dBFS -> {output_mp3.name}"
    )


def master_stinger_track(
    name: str,
    midi_path: Path,
    output_mp3: Path,
    duration_sec: float,
    synth_gain: float,
    limiter_drive_db: float,
    bitrate: str,
    tmp_dir: Path,
) -> None:
    raw_wav = tmp_dir / f"{name}_raw.wav"
    cathedral_wav = tmp_dir / f"{name}_cathedral.wav"

    render_fluidsynth(midi_path, raw_wav, gain=synth_gain, reverb_room=0.85, reverb_level=0.72)

    fade_dur = 0.42 if duration_sec >= 3.5 else 0.34
    fade_start = max(0.2, duration_sec - fade_dur)
    tone_chain = (
        f"{cathedral_filter_chain('stinger')},"
        f"atrim=start=0:duration={duration_sec:.3f},"
        f"afade=t=out:st={fade_start:.3f}:d={fade_dur:.3f}:curve=qsin"
    )
    run_cmd(
        [
            "ffmpeg", "-hide_banner", "-y", "-i", str(raw_wav),
            "-af", tone_chain,
            "-ar", str(SAMPLE_RATE), "-ac", "2", "-c:a", "pcm_s32le",
            str(cathedral_wav),
        ],
        f"Cathedral tone & trim {name}",
    )

    in_lufs, in_tp, in_max = measure_loudness_and_peak(cathedral_wav)
    # Peak-calibrated mastering for short cinematic stingers: brings peak cleanly to -1.6 dBFS
    # with controlled `limiter_drive_db` brass/timpani glue so stingers punch dramatically with zero clipping!
    gain_db = (-1.6 - in_max) + limiter_drive_db

    master_af = f"volume={gain_db:.2f}dB,alimiter=level_in=1:level_out=1:limit=0.835:attack=4:release=75:level=false"
    run_cmd(
        [
            "ffmpeg", "-hide_banner", "-y", "-i", str(cathedral_wav),
            "-af", master_af,
            "-ar", str(SAMPLE_RATE), "-ac", "2",
            "-c:a", "libmp3lame", "-b:a", bitrate, "-write_xing", "1",
            str(output_mp3),
        ],
        f"Master & encode {output_mp3.name}",
    )
    print(
        f"  [{name}] pre-master={in_lufs:.1f} LUFS / peak={in_max:.1f} dBFS | gain={gain_db:+.2f} dB -> {output_mp3.name}"
    )


def verify_mp3(path: Path) -> Dict[str, str]:
    """Inspect duration, sample rate, channels, bitrate, file size, and peak dB via ffprobe & volumedetect."""
    probe = run_cmd(
        [
            "ffprobe", "-v", "error", "-show_entries",
            "format=duration,size,bit_rate:stream=sample_rate,channels",
            "-of", "json", str(path),
        ],
        f"ffprobe {path.name}",
    )
    pdata = json.loads(probe.stdout)
    fmt = pdata["format"]
    stream = pdata["streams"][0]

    vdet = run_cmd(
        ["ffmpeg", "-hide_banner", "-i", str(path), "-af", "volumedetect", "-f", "null", "-"],
        f"volumedetect {path.name}",
    )
    mean_v = max_v = "n/a"
    for line in vdet.stderr.splitlines():
        if "mean_volume:" in line:
            mean_v = line.split("mean_volume:")[1].strip()
        elif "max_volume:" in line:
            max_v = line.split("max_volume:")[1].strip()

    return {
        "file": path.name,
        "duration": f"{float(fmt['duration']):.3f}s",
        "size_kb": f"{int(fmt['size']) / 1024:.1f} KB",
        "sr": f"{stream['sample_rate']} Hz",
        "ch": f"{stream['channels']}ch",
        "bitrate": f"{int(fmt['bit_rate']) // 1000} kbps",
        "mean_db": mean_v,
        "max_db": max_v,
    }


def main() -> None:
    parser = argparse.ArgumentParser(description="PENN-AR-BED Studio Orchestral Score Composer & Mastering Pipeline")
    parser.add_argument(
        "--only",
        nargs="+",
        choices=["exploration", "battle", "boss_phase2", "parry", "menhir", "victory"],
        help="Optional subset of tracks to render (leaves other existing MP3s untouched).",
    )
    args = parser.parse_args()
    selected = set(args.only) if args.only else {"exploration", "battle", "boss_phase2", "parry", "menhir", "victory"}

    if not SOUNDFONT_PATH.exists():
        print(f"[ERROR] SoundFont not found at {SOUNDFONT_PATH}", file=sys.stderr)
        sys.exit(1)
    for tool in ("fluidsynth", "ffmpeg", "ffprobe"):
        if shutil.which(tool) is None:
            print(f"[ERROR] Required tool '{tool}' not found in PATH.", file=sys.stderr)
            sys.exit(1)

    OUTPUT_DIR.mkdir(parents=True, exist_ok=True)
    print("=== PENN-AR-BED V4/V6 Studio Orchestral Pipeline ===")
    print(f"SoundFont : {SOUNDFONT_PATH} ({SOUNDFONT_PATH.stat().st_size / (1024*1024):.1f} MB)")
    print(f"Output Dir: {OUTPUT_DIR}")
    print(f"Targets   : {', '.join(sorted(selected))}\n")

    rendered_files: List[str] = []

    with tempfile.TemporaryDirectory(prefix="penn_ar_bed_audio_") as tmp_str:
        tmp = Path(tmp_str)

        if "exploration" in selected:
            print("[1/6] Composing & mastering theme_exploration.mp3...")
            exp_mid = tmp / "theme_exploration.mid"
            exp_dur = compose_exploration(exp_mid)
            master_loop_track(
                name="theme_exploration",
                midi_path=exp_mid,
                output_mp3=OUTPUT_DIR / "theme_exploration.mp3",
                loop_duration_sec=exp_dur,
                style="exploration",
                target_lufs=-16.0,
                synth_gain=0.60,
                bitrate="160k",
                tmp_dir=tmp,
            )
            rendered_files.append("theme_exploration.mp3")

        if "battle" in selected:
            print("[2/6] Composing & mastering theme_battle.mp3...")
            bat_mid = tmp / "theme_battle.mid"
            bat_dur = compose_battle(bat_mid)
            master_loop_track(
                name="theme_battle",
                midi_path=bat_mid,
                output_mp3=OUTPUT_DIR / "theme_battle.mp3",
                loop_duration_sec=bat_dur,
                style="battle",
                target_lufs=-13.8,
                synth_gain=0.45,
                bitrate="160k",
                tmp_dir=tmp,
            )
            rendered_files.append("theme_battle.mp3")

        if "boss_phase2" in selected:
            print("[3/6] Composing & mastering theme_boss_phase2.mp3...")
            bp2_mid = tmp / "theme_boss_phase2.mid"
            bp2_dur = compose_boss_phase2(bp2_mid)
            master_loop_track(
                name="theme_boss_phase2",
                midi_path=bp2_mid,
                output_mp3=OUTPUT_DIR / "theme_boss_phase2.mp3",
                loop_duration_sec=bp2_dur,
                style="boss_phase2",
                target_lufs=-13.5,
                synth_gain=0.42,
                bitrate="160k",
                tmp_dir=tmp,
            )
            rendered_files.append("theme_boss_phase2.mp3")

        if "parry" in selected:
            print("[4/6] Composing & mastering stinger_parry_counter.mp3...")
            parry_mid = tmp / "stinger_parry_counter.mid"
            parry_dur = compose_stinger_parry(parry_mid)
            master_stinger_track(
                name="stinger_parry_counter",
                midi_path=parry_mid,
                output_mp3=OUTPUT_DIR / "stinger_parry_counter.mp3",
                duration_sec=parry_dur,
                synth_gain=0.34,
                limiter_drive_db=2.2,
                bitrate="128k",
                tmp_dir=tmp,
            )
            rendered_files.append("stinger_parry_counter.mp3")

        if "menhir" in selected:
            print("[5/6] Composing & mastering stinger_menhir.mp3...")
            menhir_mid = tmp / "stinger_menhir.mid"
            menhir_dur = compose_stinger_menhir(menhir_mid)
            master_stinger_track(
                name="stinger_menhir",
                midi_path=menhir_mid,
                output_mp3=OUTPUT_DIR / "stinger_menhir.mp3",
                duration_sec=menhir_dur,
                synth_gain=0.45,
                limiter_drive_db=1.2,
                bitrate="128k",
                tmp_dir=tmp,
            )
            rendered_files.append("stinger_menhir.mp3")

        if "victory" in selected:
            print("[6/6] Composing & mastering stinger_victory.mp3...")
            vic_mid = tmp / "stinger_victory.mid"
            vic_dur = compose_stinger_victory(vic_mid)
            master_stinger_track(
                name="stinger_victory",
                midi_path=vic_mid,
                output_mp3=OUTPUT_DIR / "stinger_victory.mp3",
                duration_sec=vic_dur,
                synth_gain=0.55,
                limiter_drive_db=1.0,
                bitrate="128k",
                tmp_dir=tmp,
            )
            rendered_files.append("stinger_victory.mp3")

    print("\n=== VERIFICATION REPORT (ffprobe + volumedetect) ===")
    for fname in rendered_files:
        p = OUTPUT_DIR / fname
        if not p.exists():
            print(f"[ERROR] Missing expected output: {p}", file=sys.stderr)
            sys.exit(1)
        stats = verify_mp3(p)
        print(
            f"  {stats['file']:26s} | {stats['duration']:>7s} | {stats['size_kb']:>9s} | "
            f"{stats['sr']} {stats['ch']} {stats['bitrate']:>8s} | "
            f"mean={stats['mean_db']} | peak={stats['max_db']}"
        )
    print(f"\nGenerated and verified {len(rendered_files)} orchestral studio MP3 track(s) cleanly!")


if __name__ == "__main__":
    main()
