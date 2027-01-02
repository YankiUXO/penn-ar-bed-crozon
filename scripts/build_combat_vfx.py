#!/usr/bin/env python3
"""
Procedural Franco-Belgian BD Combat VFX Texture Atlas Generator (Phase 1.3).

Generates a crisp, hand-inked 2048x1024 RGBA WebP atlas (<= 300 KB) with 2x
supersampled ligne-claire ink outlines (#0d1114), vibrant Breton domain colors,
clean per-cell edge bleed, and exact normalized UV rects [u0, v0, u1, v1].

Outputs:
  - public/fx/combat_vfx_atlas.webp (2048x1024 RGBA WebP, <= 300 KB)
  - public/fx/combat_vfx_atlas.json (normalized [u0, v0, u1, v1] rects + metadata)
"""

from __future__ import annotations

import json
import math
import sys
from pathlib import Path
from typing import Any

import numpy as np
from PIL import Image, ImageDraw, ImageFilter

REPO_ROOT = Path(__file__).resolve().parent.parent
PUBLIC_FX_DIR = REPO_ROOT / "public" / "fx"

sys.path.insert(0, str(REPO_ROOT / "scripts"))
from process_bd_art import edge_bleed_rgba, save_webp_under_budget  # noqa: E402

ATLAS_W = 2048
ATLAS_H = 1024
CELL = 256
SUPERSAMPLE = 2
MAX_ATLAS_BYTES = 300 * 1024

INK = (13, 17, 20, 255)  # Canonical Franco-Belgian BD ink #0d1114
WHITE = (252, 250, 244, 255)
CREAM = (248, 238, 212, 255)


def new_cell(w: int = CELL, h: int = CELL) -> tuple[Image.Image, ImageDraw.ImageDraw]:
    im = Image.new("RGBA", (w * SUPERSAMPLE, h * SUPERSAMPLE), (0, 0, 0, 0))
    return im, ImageDraw.Draw(im, "RGBA")


def finish_cell(im: Image.Image, target_w: int = CELL, target_h: int = CELL) -> Image.Image:
    down = im.resize((target_w, target_h), Image.Resampling.LANCZOS)
    arr = np.array(down, dtype=np.uint8)
    # Snap near-zero stray alpha to 0 for crisp BD silhouettes & clean WebP compression
    arr[arr[..., 3] < 8, 3] = 0
    # Enforce 2px transparent gutter around cell perimeter so neighboring cells never bleed
    arr[:2, :, 3] = 0
    arr[-2:, :, 3] = 0
    arr[:, :2, 3] = 0
    arr[:, -2:, 3] = 0
    arr = edge_bleed_rgba(arr, passes=4, alpha_thresh=14)
    return Image.fromarray(arr, mode="RGBA")


def poly_pts(pts: list[tuple[float, float]]) -> list[tuple[float, float]]:
    return [(float(x), float(y)) for x, y in pts]


def add_radial_glow(
    base: Image.Image,
    cx: float,
    cy: float,
    radius: float,
    color: tuple[int, int, int],
    max_alpha: int = 120,
    power: float = 2.4,
) -> None:
    w, h = base.size
    yy, xx = np.mgrid[0:h, 0:w]
    dist = np.sqrt((xx - cx) ** 2 + (yy - cy) ** 2) / max(1.0, radius)
    falloff = np.clip(1.0 - dist, 0.0, 1.0) ** power
    alpha = np.clip(falloff * max_alpha, 0, 255).astype(np.uint8)
    alpha[alpha < 10] = 0
    glow = np.zeros((h, w, 4), dtype=np.uint8)
    glow[..., 0] = color[0]
    glow[..., 1] = color[1]
    glow[..., 2] = color[2]
    glow[..., 3] = alpha
    base.alpha_composite(Image.fromarray(glow, mode="RGBA"))


def draw_inked_polygon(
    draw: ImageDraw.ImageDraw,
    pts: list[tuple[float, float]],
    fill: tuple[int, int, int, int],
    outline: tuple[int, int, int, int] = INK,
    width: int = 8,
) -> None:
    p = poly_pts(pts)
    draw.polygon(p, fill=fill)
    if width > 0 and len(p) >= 2:
        draw.line(p + [p[0]], fill=outline, width=width, joint="curve")


def draw_tapered_arc(
    draw: ImageDraw.ImageDraw,
    cx: float,
    cy: float,
    r_mid: float,
    a0: float,
    a1: float,
    max_thickness: float,
    fill: tuple[int, int, int, int],
    outline: tuple[int, int, int, int] = INK,
    outline_w: int = 9,
    steps: int = 44,
    skew_peak: float = 0.62,
    squash_y: float = 1.0,
) -> None:
    outer: list[tuple[float, float]] = []
    inner: list[tuple[float, float]] = []
    for i in range(steps + 1):
        t = i / float(steps)
        ang = a0 + (a1 - a0) * t
        # Asymmetric teardrop thickness profile (sharp leading edge, sweeping tail)
        if t < skew_peak:
            profile = math.sin((t / skew_peak) * (math.pi * 0.5)) ** 1.15
        else:
            profile = math.cos(((t - skew_peak) / max(1e-4, 1.0 - skew_peak)) * (math.pi * 0.5)) ** 0.85
        half_th = max(1.0, max_thickness * 0.5 * profile)
        ro = r_mid + half_th * 1.18
        ri = max(8.0, r_mid - half_th * 0.82)
        outer.append((cx + math.cos(ang) * ro, cy + math.sin(ang) * ro * squash_y))
        inner.append((cx + math.cos(ang) * ri, cy + math.sin(ang) * ri * squash_y))
    pts = outer + list(reversed(inner))
    draw_inked_polygon(draw, pts, fill=fill, outline=outline, width=outline_w)


# ---------------------------------------------------------------------------
# ROW 0: Weapon Slashes, Granite Obelisk/Shards/Cracks, Sea Wave & Brine
# ---------------------------------------------------------------------------


def make_slash_standard() -> Image.Image:
    im, d = new_cell()
    cx, cy = 248.0, 268.0
    # Outer sweeping inked crescent (neutral white/silver so tinting by any domain pops!)
    draw_tapered_arc(
        d, cx, cy, 185, math.radians(-148), math.radians(42), 84,
        fill=(228, 236, 244, 248), outline=INK, outline_w=10, skew_peak=0.68, squash_y=0.88,
    )
    # Inner hot kinetic core ribbon
    draw_tapered_arc(
        d, cx + 6, cy - 2, 190, math.radians(-136), math.radians(36), 40,
        fill=(255, 255, 255, 255), outline=(255, 255, 255, 0), outline_w=0, skew_peak=0.72, squash_y=0.88,
    )
    # Secondary thin ink trail ribbon behind slash
    draw_tapered_arc(
        d, cx - 14, cy + 10, 146, math.radians(-142), math.radians(10), 18,
        fill=(242, 248, 255, 228), outline=INK, outline_w=6, skew_peak=0.58, squash_y=0.88,
    )
    # Calligraphic BD ink flicks & trailing speed dashes
    flicks = [
        ((380, 130), (435, 96), 8),
        ((415, 200), (464, 182), 7),
        ((102, 144), (66, 118), 6),
        ((326, 364), (376, 396), 7),
    ]
    for p0, p1, w in flicks:
        d.line([p0, p1], fill=INK, width=w + 4)
        d.line([p0, p1], fill=WHITE, width=max(2, w - 2))
    return finish_cell(im)


def make_slash_heavy() -> Image.Image:
    im, d = new_cell()
    cx, cy = 240.0, 276.0
    # Wide jagged outer comic crescent
    outer: list[tuple[float, float]] = []
    inner: list[tuple[float, float]] = []
    steps = 52
    a0, a1 = math.radians(-162), math.radians(52)
    for i in range(steps + 1):
        t = i / float(steps)
        ang = a0 + (a1 - a0) * t
        prof = math.sin(t * math.pi) ** 0.72
        jagged = 1.0 + (0.14 * math.sin(t * 28.0) if 0.15 < t < 0.88 else 0.0)
        ro = 192 + 64 * prof * jagged
        ri = 192 - 58 * prof * (0.85 + 0.15 * math.cos(t * 22.0))
        outer.append((cx + math.cos(ang) * ro, cy + math.sin(ang) * ro * 0.86))
        inner.append((cx + math.cos(ang) * ri, cy + math.sin(ang) * ri * 0.86))
    draw_inked_polygon(d, outer + list(reversed(inner)), fill=(238, 240, 246, 250), outline=INK, width=12)

    # Blazing white-cream impact ridge
    draw_tapered_arc(
        d, cx + 8, cy - 4, 198, math.radians(-148), math.radians(46), 54,
        fill=(255, 254, 248, 255), outline=(0, 0, 0, 0), outline_w=0, skew_peak=0.66, squash_y=0.86,
    )
    # Hand-inked BD speed-hatching lines crossing the arc
    for k in range(11):
        t = 0.16 + k * 0.068
        ang = a0 + (a1 - a0) * t
        r1 = 132 + (k % 2) * 14
        r2 = 224 + (k % 3) * 12
        p1 = (cx + math.cos(ang) * r1, cy + math.sin(ang) * r1 * 0.86)
        p2 = (cx + math.cos(ang) * r2, cy + math.sin(ang) * r2 * 0.86)
        d.line([p1, p2], fill=INK, width=5)
    return finish_cell(im)


def make_slash_flurry() -> Image.Image:
    im, d = new_cell()
    # Two intersecting dynamic cross-arcs (for Estoc d'Écume / multi-beat combos)
    draw_tapered_arc(
        d, 224, 300, 178, math.radians(-152), math.radians(16), 58,
        fill=(232, 244, 252, 246), outline=INK, outline_w=9, skew_peak=0.65, squash_y=0.72,
    )
    draw_tapered_arc(
        d, 286, 212, 178, math.radians(28), math.radians(196), 56,
        fill=(246, 252, 255, 250), outline=INK, outline_w=9, skew_peak=0.64, squash_y=0.72,
    )
    # Bright center crossing star spark
    cx, cy = 256, 256
    star: list[tuple[float, float]] = []
    for i in range(12):
        ang = i * (math.pi / 6.0) + 0.18
        rad = 78 if i % 2 == 0 else 24
        star.append((cx + math.cos(ang) * rad, cy + math.sin(ang) * rad))
    draw_inked_polygon(d, star, fill=WHITE, outline=INK, width=7)
    return finish_cell(im)


def make_granite_obelisk() -> Image.Image:
    im, d = new_cell()
    # Side erupting smaller menhir shards
    left_shard = [(126, 444), (104, 290), (146, 206), (192, 314), (186, 444)]
    right_shard = [(324, 444), (336, 292), (382, 218), (414, 336), (390, 444)]
    draw_inked_polygon(d, left_shard, fill=(116, 122, 114, 255), outline=INK, width=9)
    draw_inked_polygon(d, right_shard, fill=(98, 106, 102, 255), outline=INK, width=9)

    # Central towering Breton carved granite obelisk
    body = [(164, 456), (186, 160), (256, 42), (328, 152), (348, 456)]
    draw_inked_polygon(d, body, fill=(142, 146, 134, 255), outline=INK, width=11)
    # Sunlit ochre-granite left facet + shadowed slate right facet
    left_facet = [(168, 450), (190, 164), (256, 52), (252, 450)]
    right_facet = [(252, 450), (256, 52), (324, 156), (344, 450)]
    d.polygon(left_facet, fill=(190, 174, 142, 255))
    d.polygon(right_facet, fill=(96, 104, 102, 255))
    d.line([(256, 52), (252, 448)], fill=INK, width=7)
    d.line(body + [body[0]], fill=INK, width=11, joint="curve")

    # Glowing cyan ogham rune spine carved into obelisk
    d.line([(254, 126), (254, 372)], fill=(90, 245, 236, 255), width=9)
    for ry, lx, rx in [(164, 224, 286), (212, 214, 254), (258, 254, 298), (304, 218, 290), (346, 232, 276)]:
        d.line([(lx, ry), (rx, ry - 8)], fill=(120, 252, 245, 255), width=7)
    # Diamond glyph near apex
    diamond = [(256, 98), (274, 122), (256, 146), (238, 122)]
    draw_inked_polygon(d, diamond, fill=(148, 255, 248, 255), outline=INK, width=5)

    # Shattered base earth boulders
    boulders = [
        [(84, 456), (110, 410), (168, 418), (180, 466), (96, 472)],
        [(330, 466), (350, 414), (414, 408), (434, 456), (386, 474)],
        [(188, 468), (222, 428), (294, 430), (324, 468)],
    ]
    for b in boulders:
        draw_inked_polygon(d, b, fill=(134, 122, 98, 255), outline=INK, width=8)
    return finish_cell(im)


def make_granite_shard() -> Image.Image:
    im, d = new_cell()
    shards = [
        ([(168, 118), (288, 72), (354, 178), (294, 286), (154, 248)], (188, 166, 128, 255), (124, 118, 106, 255)),
        ([(96, 288), (188, 258), (218, 366), (144, 412), (80, 356)], (166, 148, 114, 255), (108, 104, 96, 255)),
        ([(286, 300), (402, 266), (436, 364), (356, 422), (272, 378)], (178, 158, 124, 255), (110, 110, 102, 255)),
        ([(338, 102), (420, 120), (404, 198), (336, 172)], (210, 186, 144, 255), (138, 126, 102, 255)),
    ]
    for pts, light_c, dark_c in shards:
        draw_inked_polygon(d, pts, fill=light_c, outline=INK, width=10)
        # Split facet shadow
        mid = pts[len(pts) // 2]
        d.polygon([pts[0], pts[1], mid, pts[-1]], fill=dark_c)
        d.line([pts[0], mid], fill=INK, width=6)
        d.line(pts + [pts[0]], fill=INK, width=10, joint="curve")
    return finish_cell(im)


def make_seismic_crack() -> Image.Image:
    im, d = new_cell()
    cx, cy = 256.0, 256.0
    # Radial jagged fissure wedges
    angles = [0.15, 0.85, 1.55, 2.35, 3.05, 3.85, 4.65, 5.45]
    for idx, base_a in enumerate(angles):
        length = 195 + (idx % 2) * 32
        pts_l: list[tuple[float, float]] = [(cx, cy)]
        pts_r: list[tuple[float, float]] = [(cx, cy)]
        for s in range(1, 7):
            frac = s / 6.0
            jitter = math.sin(idx * 3.1 + s * 2.4) * 0.14
            ang = base_a + jitter
            dist = frac * length
            width_half = (1.0 - frac * 0.88) * 18.0
            perp = ang + math.pi * 0.5
            px = cx + math.cos(ang) * dist
            py = cy + math.sin(ang) * dist
            pts_l.append((px + math.cos(perp) * width_half, py + math.sin(perp) * width_half))
            pts_r.append((px - math.cos(perp) * width_half, py - math.sin(perp) * width_half))
        fissure = pts_l + list(reversed(pts_r))
        draw_inked_polygon(d, fissure, fill=(24, 22, 24, 248), outline=(244, 198, 96, 255), width=5)
        # Inner bright fault line
        mid_line = [
            ((a[0] + b[0]) * 0.5, (a[1] + b[1]) * 0.5)
            for a, b in zip(pts_l[:5], pts_r[:5])
        ]
        d.line(mid_line, fill=(255, 224, 134, 240), width=4)

    # Central shattered stone crater core
    core = [
        (cx + math.cos(i * math.pi / 4.0) * (46 + (i % 2) * 18),
         cy + math.sin(i * math.pi / 4.0) * (46 + (i % 2) * 18))
        for i in range(8)
    ]
    draw_inked_polygon(d, core, fill=(246, 214, 126, 250), outline=INK, width=10)
    return finish_cell(im)


def make_sea_wave_crest() -> Image.Image:
    im, d = new_cell()
    # Main Hokusai/BD surging turquoise Atlantic wave body
    body = [
        (46, 444), (70, 326), (132, 212), (222, 122), (322, 92), (404, 118),
        (438, 178), (408, 230), (356, 206), (328, 166), (266, 172), (224, 228),
        (254, 294), (356, 336), (456, 378), (464, 448),
    ]
    draw_inked_polygon(d, body, fill=(38, 126, 152, 255), outline=INK, width=11)

    # Midtone teal curl highlight
    mid_wave = [
        (78, 434), (108, 314), (176, 206), (266, 136), (350, 122),
        (398, 158), (362, 164), (274, 160), (206, 232), (218, 328), (344, 396), (420, 434),
    ]
    d.polygon(mid_wave, fill=(68, 186, 214, 255))
    d.line(body + [body[0]], fill=INK, width=11, joint="curve")

    # Iconic curling white foam claws along the wave crest
    claws = [
        [(204, 146), (256, 78), (318, 66), (376, 74), (424, 110), (454, 166),
         (428, 224), (384, 244), (366, 202), (394, 172), (362, 136), (300, 132), (242, 156)],
        [(136, 228), (154, 172), (212, 142), (192, 198), (156, 234)],
        [(266, 304), (326, 286), (388, 312), (452, 344), (416, 386), (342, 360), (288, 336)],
    ]
    for claw in claws:
        draw_inked_polygon(d, claw, fill=(242, 252, 255, 255), outline=INK, width=8)

    # Flying spray foam beads
    for bx, by, br in [(434, 96, 14), (464, 138, 11), (366, 62, 10), (294, 54, 9), (448, 250, 12)]:
        d.ellipse([bx - br, by - br, bx + br, by + br], fill=(244, 253, 255, 255), outline=INK, width=6)
    return finish_cell(im)


def make_brine_spray() -> Image.Image:
    im, d = new_cell()
    # Sweeping frost-brine spray streaks radiating out
    drops = [
        (110, 340, 220, 140, 22),
        (166, 388, 306, 110, 26),
        (230, 412, 396, 158, 24),
        (288, 378, 442, 254, 20),
        (86, 262, 184, 114, 16),
    ]
    for x0, y0, x1, y1, w in drops:
        dx, dy = x1 - x0, y1 - y0
        ln = math.hypot(dx, dy)
        nx, ny = -dy / ln, dx / ln
        pts = [
            (x0, y0),
            (x0 + dx * 0.68 + nx * w, y0 + dy * 0.68 + ny * w),
            (x1, y1),
            (x0 + dx * 0.68 - nx * w * 0.7, y0 + dy * 0.68 - ny * w * 0.7),
        ]
        draw_inked_polygon(d, pts, fill=(148, 236, 255, 248), outline=INK, width=7)
        inner = [
            (x0 + dx * 0.2, y0 + dy * 0.2),
            (x0 + dx * 0.72 + nx * w * 0.42, y0 + dy * 0.72 + ny * w * 0.42),
            (x0 + dx * 0.92, y0 + dy * 0.92),
            (x0 + dx * 0.72 - nx * w * 0.28, y0 + dy * 0.72 - ny * w * 0.28),
        ]
        d.polygon(inner, fill=(244, 253, 255, 255))

    # Crisp round & teardrop foam beads
    for bx, by, br in [(142, 154, 14), (242, 92, 16), (370, 96, 15), (434, 204, 13), (336, 290, 17), (176, 304, 15)]:
        d.ellipse([bx - br, by - br, bx + br, by + br], fill=(240, 252, 255, 255), outline=INK, width=6)
    return finish_cell(im)


# ---------------------------------------------------------------------------
# ROW 1: Storm Lightning, Wind Gust, Hearth Flame, Embers, Runic Seal, Briars, Wisp, Bell Wave
# ---------------------------------------------------------------------------


def make_storm_lightning() -> Image.Image:
    im, d = new_cell()
    add_radial_glow(im, 256, 256, 165, (110, 186, 255), max_alpha=105, power=2.5)
    # Main jagged forked lightning bolt
    main_bolt = [
        (292, 34), (200, 176), (266, 182), (168, 326), (240, 322), (186, 476),
        (332, 294), (264, 292), (354, 154), (284, 150), (344, 38),
    ]
    draw_inked_polygon(d, main_bolt, fill=(134, 206, 255, 255), outline=INK, width=10)
    # Blazing electric white inner bolt
    core_bolt = [
        (304, 54), (222, 172), (286, 176), (194, 316), (260, 312), (210, 444),
        (308, 302), (244, 298), (328, 162), (266, 158), (326, 54),
    ]
    d.polygon(core_bolt, fill=(248, 252, 255, 255))

    # Secondary side forks
    fork_l = [(202, 188), (112, 242), (144, 246), (92, 318), (174, 250), (148, 242), (216, 204)]
    fork_r = [(306, 224), (398, 266), (366, 276), (426, 346), (342, 278), (368, 266), (294, 240)]
    draw_inked_polygon(d, fork_l, fill=(196, 232, 255, 250), outline=INK, width=7)
    draw_inked_polygon(d, fork_r, fill=(196, 232, 255, 250), outline=INK, width=7)
    return finish_cell(im)


def make_wind_gust() -> Image.Image:
    im, d = new_cell()
    # Concentric Suroît spiral wind ribbons
    for r_base, start_a, span, thick, col in [
        (178, -0.4, 4.5, 34, (206, 234, 252, 245)),
        (124, 1.3, 4.4, 26, (238, 248, 255, 250)),
        (72, 2.7, 3.8, 18, (252, 254, 255, 255)),
    ]:
        pts_o: list[tuple[float, float]] = []
        pts_i: list[tuple[float, float]] = []
        steps = 44
        for i in range(steps + 1):
            t = i / float(steps)
            ang = start_a + span * t
            r = r_base * (1.0 - 0.34 * t)
            prof = math.sin(t * math.pi) ** 0.75
            ht = max(1.5, thick * 0.5 * prof)
            pts_o.append((256 + math.cos(ang) * (r + ht), 256 + math.sin(ang) * (r + ht) * 0.85))
            pts_i.append((256 + math.cos(ang) * max(6, r - ht), 256 + math.sin(ang) * max(6, r - ht) * 0.85))
        draw_inked_polygon(d, pts_o + list(reversed(pts_i)), fill=col, outline=INK, width=7)
    return finish_cell(im)


def make_hearth_flame() -> Image.Image:
    im, d = new_cell()
    add_radial_glow(im, 256, 290, 175, (255, 146, 38), max_alpha=95, power=2.5)
    # Outer scalloped brass-crimson flame pillar
    outer = [
        (140, 456), (104, 368), (126, 266), (102, 212), (168, 198), (164, 118),
        (216, 134), (256, 40), (300, 128), (350, 108), (344, 192), (408, 210),
        (382, 280), (404, 368), (370, 456),
    ]
    draw_inked_polygon(d, outer, fill=(238, 102, 28, 255), outline=INK, width=11)
    # Vibrant amber mid-tongue
    mid = [
        (168, 452), (144, 358), (176, 248), (206, 174), (256, 86),
        (308, 178), (338, 254), (366, 356), (342, 452),
    ]
    draw_inked_polygon(d, mid, fill=(252, 178, 52, 255), outline=INK, width=7)
    # Incandescent gold-white core flame
    core = [
        (202, 448), (190, 356), (222, 252), (256, 168), (292, 258), (322, 356), (308, 448),
    ]
    d.polygon(core, fill=(255, 244, 186, 255))
    # Floating rising ink-rimmed ember sparks
    for ex, ey, er in [(136, 130, 11), (378, 124, 12), (202, 68, 9), (322, 62, 10)]:
        d.ellipse([ex - er, ey - er, ex + er, ey + er], fill=(255, 224, 102, 255), outline=INK, width=5)
    return finish_cell(im)


def make_ember_burst() -> Image.Image:
    im, d = new_cell()
    for idx in range(14):
        ang = (idx / 14.0) * math.pi * 2.0 + 0.14
        r0 = 42 + (idx % 3) * 18
        r1 = 158 + (idx % 4) * 24
        w = 12 if idx % 2 == 0 else 8
        nx, ny = -math.sin(ang), math.cos(ang)
        cx0, cy0 = 256 + math.cos(ang) * r0, 256 + math.sin(ang) * r0
        cx1, cy1 = 256 + math.cos(ang) * r1, 256 + math.sin(ang) * r1
        cm_x, cm_y = 256 + math.cos(ang) * (r0 + (r1 - r0) * 0.55), 256 + math.sin(ang) * (r0 + (r1 - r0) * 0.55)
        pts = [
            (cx0, cy0),
            (cm_x + nx * w, cm_y + ny * w),
            (cx1, cy1),
            (cm_x - nx * w, cm_y - ny * w),
        ]
        col = (255, 218, 96, 255) if idx % 2 == 0 else (248, 128, 38, 250)
        draw_inked_polygon(d, pts, fill=col, outline=INK, width=6)
    # Hot center flare
    d.ellipse([212, 212, 300, 300], fill=(255, 244, 196, 255), outline=INK, width=8)
    return finish_cell(im)


def make_runic_seal() -> Image.Image:
    im, d = new_cell()
    cx, cy = 256, 256
    # Neutral white/cyan-friendly inked concentric Celtic/Ogham ground seal (tintable!)
    for rad, thick, col in [
        (214, 18, INK),
        (214, 10, (242, 250, 252, 255)),
        (164, 15, INK),
        (164, 8, (232, 248, 252, 248)),
        (92, 13, INK),
        (92, 7, (250, 254, 255, 255)),
    ]:
        d.ellipse([cx - rad, cy - rad, cx + rad, cy + rad], outline=col, width=thick)

    # 8-point Celtic star + ogham bar ticks between outer and middle ring
    for i in range(16):
        ang = i * (math.pi / 8.0)
        r0 = 168 if i % 2 == 0 else 178
        r1 = 210 if i % 2 == 0 else 202
        p0 = (cx + math.cos(ang) * r0, cy + math.sin(ang) * r0)
        p1 = (cx + math.cos(ang) * r1, cy + math.sin(ang) * r1)
        d.line([p0, p1], fill=INK, width=13)
        d.line([p0, p1], fill=WHITE, width=7)

    # Inscribed hexagram / octagram diamond runes
    for offset in (0.0, math.pi / 4.0):
        sq = [
            (cx + math.cos(offset + k * math.pi * 0.5) * 160,
             cy + math.sin(offset + k * math.pi * 0.5) * 160)
            for k in range(4)
        ]
        d.line(sq + [sq[0]], fill=INK, width=12, joint="curve")
        d.line(sq + [sq[0]], fill=(242, 252, 255, 245), width=6, joint="curve")

    # Central ogham diamond jewel
    core = [(cx, cy - 42), (cx + 42, cy), (cx, cy + 42), (cx - 42, cy)]
    draw_inked_polygon(d, core, fill=WHITE, outline=INK, width=8)
    return finish_cell(im)


def make_shadow_briars() -> Image.Image:
    im, d = new_cell()
    # Three coiling thorny Yeun Elez briar vines erupting upward
    vines = [
        (-86, 0.9, (52, 42, 78, 255), (102, 244, 188, 255)),
        (8, 1.05, (42, 34, 68, 255), (146, 114, 252, 255)),
        (94, 0.88, (58, 46, 86, 255), (96, 238, 184, 255)),
    ]
    for x_off, amp, body_col, rim_col in vines:
        pts_l: list[tuple[float, float]] = []
        pts_r: list[tuple[float, float]] = []
        steps = 28
        for i in range(steps + 1):
            t = i / float(steps)
            y = 468 - t * 408
            x = 256 + x_off * (1.0 - t * 0.45) + math.sin(t * 7.5 + x_off * 0.03) * 44 * amp * (1.0 - t * 0.3)
            hw = max(3.5, 22.0 * (1.0 - t * 0.78))
            pts_l.append((x - hw, y))
            pts_r.append((x + hw, y))
            # Sharp ink thorns along vine
            if 3 <= i <= 23 and i % 4 == 0:
                side = 1 if (i // 4) % 2 == 0 else -1
                tip = (x + side * (hw + 26), y - 16)
                thorn = [(x + side * hw * 0.5, y + 10), tip, (x + side * hw * 0.4, y - 10)]
                draw_inked_polygon(d, thorn, fill=rim_col, outline=INK, width=6)
        vine_poly = pts_l + list(reversed(pts_r))
        draw_inked_polygon(d, vine_poly, fill=body_col, outline=INK, width=9)
        d.line(pts_l[2::2], fill=rim_col, width=4)
    return finish_cell(im)


def make_spectral_wisp() -> Image.Image:
    im, d = new_cell()
    add_radial_glow(im, 256, 250, 155, (118, 86, 246), max_alpha=95, power=2.5)
    # Curling ghost flame plume
    plume = [
        (256, 466), (176, 396), (138, 294), (156, 190), (208, 128), (192, 62),
        (258, 92), (312, 44), (318, 132), (368, 204), (364, 314), (324, 404),
    ]
    draw_inked_polygon(d, plume, fill=(104, 88, 228, 248), outline=INK, width=10)
    inner = [
        (256, 412), (198, 344), (186, 246), (222, 166), (262, 114),
        (308, 174), (324, 268), (300, 352),
    ]
    draw_inked_polygon(d, inner, fill=(92, 244, 226, 252), outline=INK, width=6)
    # Spectral Annwn diamond eye inside wisp
    eye = [(202, 246), (256, 210), (310, 246), (256, 282)]
    draw_inked_polygon(d, eye, fill=(246, 255, 254, 255), outline=INK, width=7)
    d.ellipse([240, 230, 272, 262], fill=INK)
    d.ellipse([248, 238, 264, 254], fill=(120, 255, 246, 255))
    return finish_cell(im)


def make_bell_wave() -> Image.Image:
    im, d = new_cell()
    cx, cy = 256, 256
    # Expanding bronze acoustic shockwave arcs (left & right symmetrical bell resonance)
    for r, w, col in [
        (206, 26, (238, 190, 88, 248)),
        (146, 22, (112, 242, 232, 250)),
        (88, 18, (254, 236, 168, 255)),
    ]:
        draw_tapered_arc(d, cx, cy, r, math.radians(-64), math.radians(64), w, fill=col, outline=INK, outline_w=7, skew_peak=0.5)
        draw_tapered_arc(d, cx, cy, r, math.radians(116), math.radians(244), w, fill=col, outline=INK, outline_w=7, skew_peak=0.5)

    # Central stylized Breton bronze bell silhouette
    bell = [
        (232, 182), (280, 182), (298, 266), (324, 304), (188, 304), (214, 266),
    ]
    draw_inked_polygon(d, bell, fill=(226, 174, 68, 255), outline=INK, width=9)
    d.ellipse([238, 294, 274, 326], fill=(252, 232, 152, 255), outline=INK, width=7)
    d.arc([234, 156, 278, 200], 180, 360, fill=INK, width=9)
    return finish_cell(im)


# ---------------------------------------------------------------------------
# ROW 2: Impact Starburst, Shockwave Ring, Speed Lines, Parry Spark,
#        Aegis Ward, Ship Harpoon, Fanal Flare, Telegraph Hex
# ---------------------------------------------------------------------------


def make_impact_starburst() -> Image.Image:
    im, d = new_cell()
    cx, cy = 256, 256
    # 14-point classic Franco-Belgian spiky impact burst
    outer: list[tuple[float, float]] = []
    inner: list[tuple[float, float]] = []
    spikes = 14
    for i in range(spikes * 2):
        ang = (i / float(spikes * 2)) * math.pi * 2.0
        if i % 2 == 0:
            r_o = 224 if (i // 2) % 2 == 0 else 174
            r_i = r_o * 0.68
        else:
            r_o = 78 + ((i // 2) % 3) * 12
            r_i = r_o * 0.62
        outer.append((cx + math.cos(ang) * r_o, cy + math.sin(ang) * r_o))
        inner.append((cx + math.cos(ang) * r_i, cy + math.sin(ang) * r_i))
    draw_inked_polygon(d, outer, fill=(252, 214, 102, 255), outline=INK, width=11)
    draw_inked_polygon(d, inner, fill=(255, 252, 236, 255), outline=INK, width=6)
    return finish_cell(im)


def make_shockwave_ring() -> Image.Image:
    im, d = new_cell()
    cx, cy = 256, 256
    # Neutral tintable comic pressure ring with jagged inner/outer energy ticks
    for rad, thick, col in [
        (206, 30, INK),
        (206, 18, (244, 248, 252, 252)),
        (164, 14, INK),
        (164, 7, (255, 255, 255, 242)),
    ]:
        d.ellipse([cx - rad, cy - rad, cx + rad, cy + rad], outline=col, width=thick)
    # Radial pressure dashes bursting outward
    for i in range(18):
        ang = (i / 18.0) * math.pi * 2.0 + 0.1
        r0 = 172 if i % 2 == 0 else 192
        r1 = 236 if i % 2 == 0 else 224
        p0 = (cx + math.cos(ang) * r0, cy + math.sin(ang) * r0)
        p1 = (cx + math.cos(ang) * r1, cy + math.sin(ang) * r1)
        d.line([p0, p1], fill=INK, width=10)
        d.line([p0, p1], fill=WHITE, width=4)
    return finish_cell(im)


def make_speed_lines() -> Image.Image:
    im, d = new_cell()
    cx, cy = 256, 256
    # Open center, razor-sharp radial BD action wedges around perimeter (tintable!)
    count = 28
    for i in range(count):
        ang = (i / float(count)) * math.pi * 2.0
        r_in = 88 + (i % 3) * 26
        r_out = 242
        half_ang = 0.048 if i % 2 == 0 else 0.028
        pts = [
            (cx + math.cos(ang) * r_in, cy + math.sin(ang) * r_in),
            (cx + math.cos(ang - half_ang) * r_out, cy + math.sin(ang - half_ang) * r_out),
            (cx + math.cos(ang + half_ang) * r_out, cy + math.sin(ang + half_ang) * r_out),
        ]
        fill = WHITE if i % 2 == 0 else (218, 232, 242, 242)
        draw_inked_polygon(d, pts, fill=fill, outline=INK, width=5)
    return finish_cell(im)


def make_parry_spark() -> Image.Image:
    im, d = new_cell()
    cx, cy = 256, 256
    add_radial_glow(im, cx, cy, 165, (255, 214, 108), max_alpha=120, power=2.5)
    # Razor 4-point primary golden steel cross + 4-point diagonal cyan-white secondary cross
    cross_diag: list[tuple[float, float]] = []
    for i in range(8):
        ang = i * (math.pi * 0.25) + math.pi * 0.25
        rad = 178 if i % 2 == 0 else 30
        cross_diag.append((cx + math.cos(ang) * rad, cy + math.sin(ang) * rad))
    draw_inked_polygon(d, cross_diag, fill=(134, 248, 242, 250), outline=INK, width=8)

    cross_main: list[tuple[float, float]] = []
    for i in range(8):
        ang = i * (math.pi * 0.25)
        rad = 236 if i % 2 == 0 else 38
        cross_main.append((cx + math.cos(ang) * rad, cy + math.sin(ang) * rad))
    draw_inked_polygon(d, cross_main, fill=(255, 224, 118, 255), outline=INK, width=9)

    # White core diamond
    core = [(cx, cy - 58), (cx + 58, cy), (cx, cy + 58), (cx - 58, cy)]
    d.polygon(core, fill=(255, 255, 248, 255))

    # Flying sparks
    for ang_deg, r0, r1 in [(22, 116, 194), (68, 128, 206), (156, 120, 198), (212, 116, 190), (298, 124, 208), (336, 118, 196)]:
        ang = math.radians(ang_deg)
        p0 = (cx + math.cos(ang) * r0, cy + math.sin(ang) * r0)
        p1 = (cx + math.cos(ang) * r1, cy + math.sin(ang) * r1)
        d.line([p0, p1], fill=INK, width=11)
        d.line([p0, p1], fill=(255, 242, 184, 255), width=5)
    return finish_cell(im)


def make_aegis_ward() -> Image.Image:
    im, d = new_cell()
    cx, cy = 256, 256
    # Hexagonal Breton carved granite-and-brass ward shield
    outer = [
        (cx + math.cos(k * math.pi / 3.0 - math.pi / 6.0) * 204,
         cy + math.sin(k * math.pi / 3.0 - math.pi / 6.0) * 212)
        for k in range(6)
    ]
    inner = [
        (cx + math.cos(k * math.pi / 3.0 - math.pi / 6.0) * 158,
         cy + math.sin(k * math.pi / 3.0 - math.pi / 6.0) * 166)
        for k in range(6)
    ]
    draw_inked_polygon(d, outer, fill=(196, 158, 86, 250), outline=INK, width=11)
    draw_inked_polygon(d, inner, fill=(76, 142, 150, 232), outline=INK, width=8)
    # Glowing inner granite-rune chevron
    rune_pts = [
        (cx, cy - 118), (cx + 76, cy - 28), (cx + 76, cy + 54),
        (cx, cy + 122), (cx - 76, cy + 54), (cx - 76, cy - 28),
    ]
    d.line(rune_pts + [rune_pts[0]], fill=(124, 252, 244, 255), width=10, joint="curve")
    d.line([(cx, cy - 112), (cx, cy + 116)], fill=(252, 236, 178, 255), width=8)
    return finish_cell(im)


def make_ship_harpoon() -> Image.Image:
    im, d = new_cell()
    # Trailing inked hemp/chain wake curve from bottom-left
    rope = [(54, 442), (118, 396), (170, 344), (218, 294)]
    d.line(rope, fill=INK, width=18, joint="curve")
    d.line(rope, fill=(186, 144, 86, 255), width=8, joint="curve")
    # Speed wake lines behind harpoon
    for off in (-32, 30):
        d.line([(72 + off, 404 + off), (240 + off, 236 + off)], fill=INK, width=8)
        d.line([(72 + off, 404 + off), (240 + off, 236 + off)], fill=(212, 242, 252, 235), width=4)

    # Forged iron/brass harpoon shaft (angled bottom-left -> top-right)
    shaft = [(146, 366), (394, 118), (410, 134), (162, 382)]
    draw_inked_polygon(d, shaft, fill=(134, 148, 158, 255), outline=INK, width=9)
    # Barbed steel fluke head
    head = [
        (456, 56), (396, 186), (366, 144), (324, 114),
    ]
    draw_inked_polygon(d, head, fill=(236, 244, 248, 255), outline=INK, width=10)
    # Brass binding collar
    collar = [(322, 166), (348, 140), (374, 166), (348, 192)]
    draw_inked_polygon(d, collar, fill=(238, 180, 66, 255), outline=INK, width=7)
    return finish_cell(im)


def make_fanal_flare() -> Image.Image:
    im, d = new_cell()
    cx, cy = 256, 256
    add_radial_glow(im, cx, cy, 180, (255, 196, 78), max_alpha=125, power=2.3)
    # 12 alternating sacred brass sun-rays
    rays: list[tuple[float, float]] = []
    for i in range(24):
        ang = (i / 24.0) * math.pi * 2.0
        if i % 2 == 0:
            r = 232 if (i // 2) % 2 == 0 else 166
        else:
            r = 66
        rays.append((cx + math.cos(ang) * r, cy + math.sin(ang) * r))
    draw_inked_polygon(d, rays, fill=(252, 198, 76, 255), outline=INK, width=8)
    # Brass lighthouse cage ring
    d.ellipse([cx - 88, cy - 88, cx + 88, cy + 88], fill=(255, 246, 206, 255), outline=INK, width=9)
    d.ellipse([cx - 46, cy - 46, cx + 46, cy + 46], fill=(255, 255, 248, 255), outline=(242, 174, 48, 255), width=6)
    return finish_cell(im)


def make_telegraph_hex() -> Image.Image:
    im, d = new_cell()
    cx, cy = 256, 256
    # Crisp high-contrast neutral tintable hex/star ring for 2.5D stage telegraphs
    # (Tinted Gold / Crimson / Cyan at runtime without losing black ink readability!)
    outer_hex = [
        (cx + math.cos(k * math.pi / 3.0) * 214, cy + math.sin(k * math.pi / 3.0) * 214)
        for k in range(6)
    ]
    inner_hex = [
        (cx + math.cos(k * math.pi / 3.0 + math.pi / 6.0) * 168,
         cy + math.sin(k * math.pi / 3.0 + math.pi / 6.0) * 168)
        for k in range(6)
    ]
    d.line(outer_hex + [outer_hex[0]], fill=INK, width=22, joint="curve")
    d.line(outer_hex + [outer_hex[0]], fill=WHITE, width=11, joint="curve")
    d.line(inner_hex + [inner_hex[0]], fill=INK, width=16, joint="curve")
    d.line(inner_hex + [inner_hex[0]], fill=(240, 246, 250, 248), width=8, joint="curve")

    # 6 sharp corner chevrons pointing inward toward threat
    for k in range(6):
        ang = k * math.pi / 3.0
        px = cx + math.cos(ang) * 224
        py = cy + math.sin(ang) * 224
        ix = cx + math.cos(ang) * 172
        iy = cy + math.sin(ang) * 172
        nx, ny = -math.sin(ang) * 20, math.cos(ang) * 20
        chev = [(px + nx, py + ny), (ix, iy), (px - nx, py - ny)]
        draw_inked_polygon(d, chev, fill=WHITE, outline=INK, width=7)
    return finish_cell(im)


# ---------------------------------------------------------------------------
# ROW 3: Hand-drawn Franco-Belgian BD Comic Onomatopoeia Bursts (512x256 each!)
# Custom geometric comic block-letter polygons -> zero system font dependency!
# ---------------------------------------------------------------------------

# Each glyph is a list of closed polygons in normalized [0..1] x [0..1] box
GLYPH_POLYS: dict[str, list[list[tuple[float, float]]]] = {
    "K": [
        [(0.06, 0.04), (0.34, 0.04), (0.34, 0.96), (0.06, 0.96)],
        [(0.28, 0.44), (0.68, 0.04), (0.98, 0.04), (0.54, 0.50), (0.98, 0.96), (0.66, 0.96), (0.28, 0.56)],
    ],
    "R": [
        [(0.06, 0.04), (0.34, 0.04), (0.34, 0.96), (0.06, 0.96)],
        [(0.26, 0.04), (0.76, 0.04), (0.94, 0.22), (0.94, 0.44), (0.72, 0.58), (0.26, 0.58), (0.26, 0.40), (0.62, 0.40), (0.68, 0.30), (0.60, 0.22), (0.26, 0.22)],
        [(0.42, 0.50), (0.68, 0.50), (0.96, 0.96), (0.66, 0.96)],
    ],
    "A": [
        [(0.34, 0.04), (0.66, 0.04), (0.98, 0.96), (0.68, 0.96), (0.60, 0.72), (0.40, 0.72), (0.32, 0.96), (0.02, 0.96)],
        [(0.44, 0.52), (0.56, 0.52), (0.50, 0.30)],
    ],
    "Z": [
        [(0.06, 0.04), (0.94, 0.04), (0.94, 0.26), (0.44, 0.74), (0.94, 0.74), (0.94, 0.96), (0.06, 0.96), (0.06, 0.74), (0.56, 0.26), (0.06, 0.26)],
    ],
    "I": [
        [(0.18, 0.04), (0.82, 0.04), (0.82, 0.24), (0.64, 0.24), (0.64, 0.76), (0.82, 0.76), (0.82, 0.96), (0.18, 0.96), (0.18, 0.76), (0.36, 0.76), (0.36, 0.24), (0.18, 0.24)],
    ],
    "N": [
        [(0.06, 0.04), (0.34, 0.04), (0.68, 0.58), (0.68, 0.04), (0.94, 0.04), (0.94, 0.96), (0.66, 0.96), (0.32, 0.42), (0.32, 0.96), (0.06, 0.96)],
    ],
    "G": [
        [(0.24, 0.04), (0.86, 0.04), (0.94, 0.26), (0.36, 0.26), (0.30, 0.34), (0.30, 0.66), (0.38, 0.74), (0.68, 0.74), (0.68, 0.60), (0.48, 0.60), (0.48, 0.42), (0.96, 0.42), (0.96, 0.84), (0.78, 0.96), (0.22, 0.96), (0.04, 0.78), (0.04, 0.22)],
    ],
    "B": [
        [(0.06, 0.04), (0.74, 0.04), (0.92, 0.18), (0.92, 0.40), (0.76, 0.49), (0.96, 0.60), (0.96, 0.82), (0.76, 0.96), (0.06, 0.96)],
        [(0.34, 0.22), (0.62, 0.22), (0.66, 0.31), (0.62, 0.40), (0.34, 0.40)],
        [(0.34, 0.58), (0.66, 0.58), (0.70, 0.68), (0.66, 0.78), (0.34, 0.78)],
    ],
    "O": [
        [(0.22, 0.04), (0.78, 0.04), (0.96, 0.22), (0.96, 0.78), (0.78, 0.96), (0.22, 0.96), (0.04, 0.78), (0.04, 0.22)],
        [(0.34, 0.26), (0.66, 0.26), (0.68, 0.74), (0.32, 0.74)],
    ],
    "U": [
        [(0.06, 0.04), (0.34, 0.04), (0.34, 0.68), (0.42, 0.74), (0.58, 0.74), (0.66, 0.68), (0.66, 0.04), (0.94, 0.04), (0.94, 0.78), (0.76, 0.96), (0.24, 0.96), (0.06, 0.78)],
    ],
    "M": [
        [(0.04, 0.04), (0.32, 0.04), (0.50, 0.42), (0.68, 0.04), (0.96, 0.04), (0.96, 0.96), (0.70, 0.96), (0.70, 0.48), (0.56, 0.74), (0.44, 0.74), (0.30, 0.48), (0.30, 0.96), (0.04, 0.96)],
    ],
    "S": [
        [(0.20, 0.04), (0.90, 0.04), (0.90, 0.26), (0.36, 0.26), (0.36, 0.38), (0.78, 0.38), (0.96, 0.54), (0.96, 0.80), (0.78, 0.96), (0.08, 0.96), (0.08, 0.74), (0.64, 0.74), (0.64, 0.60), (0.22, 0.60), (0.04, 0.44), (0.04, 0.20)],
    ],
    "!": [
        [(0.24, 0.02), (0.76, 0.02), (0.66, 0.64), (0.34, 0.64)],
        [(0.28, 0.74), (0.72, 0.74), (0.72, 0.98), (0.28, 0.98)],
    ],
}

# Hole polygons (index >= 1 in these glyphs are cutouts)
GLYPH_HOLES: dict[str, set[int]] = {
    "A": {1},
    "B": {1, 2},
    "O": {1},
}


def draw_bd_word(
    im: Image.Image,
    d: ImageDraw.ImageDraw,
    word: str,
    burst_bg: tuple[int, int, int, int],
    burst_inner: tuple[int, int, int, int],
    letter_fill: tuple[int, int, int, int],
    letter_hi: tuple[int, int, int, int],
    tilt_deg: float = -6.0,
) -> None:
    w, h = im.size  # 1024 x 512
    cx, cy = w * 0.5, h * 0.5

    # Jagged Franco-Belgian comic starburst backing behind text
    outer: list[tuple[float, float]] = []
    inner: list[tuple[float, float]] = []
    spikes = 22
    for i in range(spikes * 2):
        ang = (i / float(spikes * 2)) * math.pi * 2.0
        rx = 466 if i % 2 == 0 else 366
        ry = 222 if i % 2 == 0 else 154
        jitter = 1.0 + 0.08 * math.sin(i * 3.7)
        outer.append((cx + math.cos(ang) * rx * jitter, cy + math.sin(ang) * ry * jitter))
        inner.append((cx + math.cos(ang) * rx * 0.77 * jitter, cy + math.sin(ang) * ry * 0.77 * jitter))
    draw_inked_polygon(d, outer, fill=burst_bg, outline=INK, width=12)
    draw_inked_polygon(d, inner, fill=burst_inner, outline=INK, width=7)

    # Letter layout in supersampled space (clean breathing room for 5-6 letters!)
    n = len(word)
    gap = 18.0
    max_span = 760.0
    letter_w = min(116.0, (max_span - gap * max(0, n - 1)) / max(1, n))
    letter_h = 188.0 if n >= 6 else 198.0
    total_w = n * letter_w + (n - 1) * gap
    start_x = cx - total_w * 0.5
    tilt_rad = math.radians(tilt_deg)
    cos_t, sin_t = math.cos(tilt_rad), math.sin(tilt_rad)

    def xform(x: float, y: float, dx: float = 0.0, dy: float = 0.0) -> tuple[float, float]:
        rx = x - cx
        ry = y - cy
        return (cx + rx * cos_t - ry * sin_t + dx, cy + rx * sin_t + ry * cos_t + dy)

    # Pass 1: Bold offset comic ink drop-shadow
    for idx, ch in enumerate(word):
        polys = GLYPH_POLYS.get(ch, [])
        holes = GLYPH_HOLES.get(ch, set())
        bx = start_x + idx * (letter_w + gap)
        by = cy - letter_h * 0.5 + math.sin(idx * 1.35) * 11.0
        for p_idx, poly in enumerate(polys):
            if p_idx in holes:
                continue
            pts = [xform(bx + px * letter_w, by + py * letter_h, 13, 15) for px, py in poly]
            draw_inked_polygon(d, pts, fill=INK, outline=INK, width=16)

    # Pass 2: Main vibrant letter fill + crisp black ink border (no doubled highlight artifact!)
    for idx, ch in enumerate(word):
        polys = GLYPH_POLYS.get(ch, [])
        holes = GLYPH_HOLES.get(ch, set())
        bx = start_x + idx * (letter_w + gap)
        by = cy - letter_h * 0.5 + math.sin(idx * 1.35) * 11.0
        fill_c = letter_hi if idx % 2 == 1 else letter_fill
        for p_idx, poly in enumerate(polys):
            pts = [xform(bx + px * letter_w, by + py * letter_h) for px, py in poly]
            if p_idx in holes:
                draw_inked_polygon(d, pts, fill=burst_inner, outline=INK, width=9)
            else:
                draw_inked_polygon(d, pts, fill=fill_c, outline=INK, width=11)


def make_ono_kraak() -> Image.Image:
    im, d = new_cell(CELL * 2, CELL)
    draw_bd_word(
        im, d, "KRAAK!",
        burst_bg=(206, 154, 72, 255),
        burst_inner=(248, 224, 152, 255),
        letter_fill=(242, 126, 38, 255),
        letter_hi=(252, 166, 56, 255),
        tilt_deg=-5.5,
    )
    return finish_cell(im, CELL * 2, CELL)


def make_ono_zing() -> Image.Image:
    im, d = new_cell(CELL * 2, CELL)
    draw_bd_word(
        im, d, "ZING!",
        burst_bg=(76, 224, 218, 255),
        burst_inner=(244, 252, 255, 255),
        letter_fill=(248, 198, 66, 255),
        letter_hi=(255, 224, 112, 255),
        tilt_deg=-7.0,
    )
    return finish_cell(im, CELL * 2, CELL)


def make_ono_boum() -> Image.Image:
    im, d = new_cell(CELL * 2, CELL)
    draw_bd_word(
        im, d, "BOUM!",
        burst_bg=(232, 92, 34, 255),
        burst_inner=(255, 206, 86, 255),
        letter_fill=(255, 244, 196, 255),
        letter_hi=(255, 232, 146, 255),
        tilt_deg=4.5,
    )
    return finish_cell(im, CELL * 2, CELL)


def make_ono_bris() -> Image.Image:
    im, d = new_cell(CELL * 2, CELL)
    draw_bd_word(
        im, d, "BRIS!",
        burst_bg=(116, 94, 242, 255),
        burst_inner=(154, 248, 242, 255),
        letter_fill=(86, 238, 230, 255),
        letter_hi=(222, 255, 252, 255),
        tilt_deg=-5.0,
    )
    return finish_cell(im, CELL * 2, CELL)


def build_combat_vfx_atlas() -> dict[str, Any]:
    atlas = Image.new("RGBA", (ATLAS_W, ATLAS_H), (0, 0, 0, 0))
    sprites_meta: dict[str, Any] = {}

    layout: list[tuple[str, int, int, int, int, tuple[float, float], Any]] = [
        # Row 0 (y = 0)
        ("slash_standard", 0, 0, CELL, CELL, (0.5, 0.5), make_slash_standard),
        ("slash_heavy", 256, 0, CELL, CELL, (0.5, 0.5), make_slash_heavy),
        ("slash_flurry", 512, 0, CELL, CELL, (0.5, 0.5), make_slash_flurry),
        ("granite_obelisk", 768, 0, CELL, CELL, (0.5, 0.92), make_granite_obelisk),
        ("granite_shard", 1024, 0, CELL, CELL, (0.5, 0.5), make_granite_shard),
        ("seismic_crack", 1280, 0, CELL, CELL, (0.5, 0.5), make_seismic_crack),
        ("sea_wave_crest", 1536, 0, CELL, CELL, (0.5, 0.85), make_sea_wave_crest),
        ("brine_spray", 1792, 0, CELL, CELL, (0.5, 0.5), make_brine_spray),
        # Row 1 (y = 256)
        ("storm_lightning", 0, 256, CELL, CELL, (0.5, 0.5), make_storm_lightning),
        ("wind_gust", 256, 256, CELL, CELL, (0.5, 0.5), make_wind_gust),
        ("hearth_flame", 512, 256, CELL, CELL, (0.5, 0.88), make_hearth_flame),
        ("ember_burst", 768, 256, CELL, CELL, (0.5, 0.5), make_ember_burst),
        ("runic_seal", 1024, 256, CELL, CELL, (0.5, 0.5), make_runic_seal),
        ("shadow_briars", 1280, 256, CELL, CELL, (0.5, 0.90), make_shadow_briars),
        ("spectral_wisp", 1536, 256, CELL, CELL, (0.5, 0.60), make_spectral_wisp),
        ("bell_wave", 1792, 256, CELL, CELL, (0.5, 0.5), make_bell_wave),
        # Row 2 (y = 512)
        ("impact_starburst", 0, 512, CELL, CELL, (0.5, 0.5), make_impact_starburst),
        ("shockwave_ring", 256, 512, CELL, CELL, (0.5, 0.5), make_shockwave_ring),
        ("speed_lines", 512, 512, CELL, CELL, (0.5, 0.5), make_speed_lines),
        ("parry_spark", 768, 512, CELL, CELL, (0.5, 0.5), make_parry_spark),
        ("aegis_ward", 1024, 512, CELL, CELL, (0.5, 0.5), make_aegis_ward),
        ("ship_harpoon", 1280, 512, CELL, CELL, (0.5, 0.5), make_ship_harpoon),
        ("fanal_flare", 1536, 512, CELL, CELL, (0.5, 0.5), make_fanal_flare),
        ("telegraph_hex", 1792, 512, CELL, CELL, (0.5, 0.5), make_telegraph_hex),
        # Row 3 (y = 768, wide 512x256 BD onomatopoeia bursts)
        ("ono_kraak", 0, 768, CELL * 2, CELL, (0.5, 0.5), make_ono_kraak),
        ("ono_zing", 512, 768, CELL * 2, CELL, (0.5, 0.5), make_ono_zing),
        ("ono_boum", 1024, 768, CELL * 2, CELL, (0.5, 0.5), make_ono_boum),
        ("ono_bris", 1536, 768, CELL * 2, CELL, (0.5, 0.5), make_ono_bris),
    ]

    for name, x, y, w, h, pivot, builder in layout:
        cell_im = builder()
        assert cell_im.size == (w, h), f"{name}: size mismatch {cell_im.size} != {(w, h)}"
        atlas.paste(cell_im, (x, y))
        # Inset by 1px so WebGL linear sampling stays strictly inside each cell's edge bleed
        u0 = round((x + 1.0) / ATLAS_W, 6)
        v0 = round((y + 1.0) / ATLAS_H, 6)
        u1 = round((x + w - 1.0) / ATLAS_W, 6)
        v1 = round((y + h - 1.0) / ATLAS_H, 6)
        sprites_meta[name] = {
            "uv": [u0, v0, u1, v1],
            "px": [x, y, w, h],
            "pivot": [pivot[0], pivot[1]],
        }

    PUBLIC_FX_DIR.mkdir(parents=True, exist_ok=True)
    webp_path = PUBLIC_FX_DIR / "combat_vfx_atlas.webp"
    json_path = PUBLIC_FX_DIR / "combat_vfx_atlas.json"

    sz_bytes, used_q = save_webp_under_budget(
        atlas,
        webp_path,
        MAX_ATLAS_BYTES,
        qualities=((86, 90), (82, 86), (76, 82), (70, 76), (64, 72), (58, 66), (52, 62)),
    )
    assert sz_bytes <= MAX_ATLAS_BYTES, (
        f"combat_vfx_atlas.webp exceeds 300 KB ({sz_bytes} bytes)"
    )

    manifest = {
        "version": 1,
        "uvOrigin": "top-left",
        "width": ATLAS_W,
        "height": ATLAS_H,
        "sprites": sprites_meta,
    }
    json_path.write_text(
        json.dumps(manifest, indent=2, ensure_ascii=False) + "\n",
        encoding="utf-8",
    )

    vram_mb = (ATLAS_W * ATLAS_H * 4) / (1024 * 1024)
    print(
        f"Built {webp_path.relative_to(REPO_ROOT)}: {ATLAS_W}x{ATLAS_H} RGBA, "
        f"{len(sprites_meta)} sprites, {sz_bytes / 1024:.1f} KB (q={used_q}), "
        f"VRAM ~{vram_mb:.2f} MB (no mipmaps)"
    )
    return {
        "bytes": sz_bytes,
        "quality": used_q,
        "sprites": len(sprites_meta),
        "vram_mb": vram_mb,
    }


def main() -> None:
    build_combat_vfx_atlas()


if __name__ == "__main__":
    main()
