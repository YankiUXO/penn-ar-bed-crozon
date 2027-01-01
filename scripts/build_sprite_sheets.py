#!/usr/bin/env python3
"""
Build Franco-Belgian BD overworld sprite sheets (4x3 heroes + 4x2 Breton rowboat)
from raw white-background generated sheets, reusing cutout and WebP helpers from
scripts/process_bd_art.py.

Outputs:
  - public/characters/garde-menhir/overworld_sheet.webp  (1024x768 RGBA <= 140 KB) + overworld_manifest.json
  - public/characters/passeur-ecume/overworld_sheet.webp (1024x768 RGBA <= 140 KB) + overworld_manifest.json
  - public/characters/barde-tisseur/overworld_sheet.webp (1024x768 RGBA <= 140 KB) + overworld_manifest.json
  - public/characters/ombrier-yeun/overworld_sheet.webp  (1024x768 RGBA <= 140 KB) + overworld_manifest.json
  - public/characters/boat/boat_sheet.webp               (1024x512 RGBA <= 110 KB) + boat_manifest.json
"""

from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path
from typing import Any

import numpy as np
from PIL import Image, ImageDraw

REPO_ROOT = Path(__file__).resolve().parent.parent
PUBLIC_DIR = REPO_ROOT / "public"
DEFAULT_RAW_DIR = Path("/home/antigravity/.gemini/jetski/brain/aa36569b24b2809b0dc003741023d0d3")

sys.path.insert(0, str(REPO_ROOT / "scripts"))
from process_bd_art import (  # noqa: E402
    edge_bleed_rgba,
    extract_white_bg_cutout,
    find_min_valley,
    remove_border_slivers,
    remove_interior_white_pockets,
    save_webp_under_budget,
)

CELL_W = 256
CELL_H = 256
HERO_FOOT_MARGIN = 10
HERO_TOP_MARGIN = 8
HERO_SIDE_MARGIN = 6
HERO_MAX_BYTES = 140 * 1024
BOAT_MAX_BYTES = 110 * 1024

HERO_SPECS: list[dict[str, Any]] = [
    {
        "id": "garde-menhir",
        "raw": "garde_menhir_ow_raw_1798819035735.jpg",
        "preserve_glow": "cyan",
        "min_pocket_px": 18,
    },
    {
        "id": "passeur-ecume",
        "raw": "passeur_ecume_ow_raw_1798819037922.jpg",
        "preserve_glow": "none",
        "min_pocket_px": 14,
    },
    {
        "id": "barde-tisseur",
        "raw": "barde_tisseur_ow_raw_1798819071353.jpg",
        "preserve_glow": "cyan",
        "min_pocket_px": 10,  # Clear white pockets between harp strings
    },
    {
        "id": "ombrier-yeun",
        "raw": "ombrier_yeun_ow_v2_1798819107727.jpg",
        "preserve_glow": "cyan",
        "min_pocket_px": 14,
    },
]

BOAT_SPEC: dict[str, Any] = {
    "id": "boat",
    "raw": "boat_ow_v2_1798819120715.jpg",
    "preserve_glow": "amber",
    "min_pocket_px": 16,
    "waterline_margin": 56,  # Hull keel at y = 200 so plunging catch oar blade (Row 0 Col 1) fits unclipped
}


def resolve_raw(raw_dir: Path, filename: str) -> Path:
    exact = raw_dir / filename
    if exact.exists():
        return exact
    prefix = filename.split("_1")[0]
    matches = sorted(raw_dir.glob(f"{prefix}*.jpg")) + sorted(raw_dir.glob(f"{prefix}*.png"))
    if not matches:
        raise FileNotFoundError(f"Could not find raw sprite sheet {filename} (or {prefix}*) in {raw_dir}")
    return matches[-1]


def split_grid_adaptive(sheet: Image.Image, cols: int, rows: int) -> list[Image.Image]:
    """Split a white-background cols x rows sprite sheet via adaptive valley gutter detection."""
    rgb = np.array(sheet.convert("RGB"), dtype=np.float32)
    h, w, _ = rgb.shape
    lum = 0.299 * rgb[..., 0] + 0.587 * rgb[..., 1] + 0.114 * rgb[..., 2]
    sat = (np.max(rgb, axis=2) - np.min(rgb, axis=2)) / np.maximum(np.max(rgb, axis=2), 1.0)
    ink = ((lum < 232.0) | (sat > 0.08)).astype(np.float32)

    row_proj = np.mean(ink, axis=1)
    y_bounds = [0]
    for r in range(1, rows):
        center = h * (r / float(rows))
        y_bounds.append(find_min_valley(row_proj, int(center - h * 0.12), int(center + h * 0.12)))
    y_bounds.append(h)

    cells: list[Image.Image] = []
    for r in range(rows):
        y0, y1 = y_bounds[r], y_bounds[r + 1]
        col_proj = np.mean(ink[y0:y1, :], axis=0)
        x_bounds = [0]
        for c in range(1, cols):
            center = w * (c / float(cols))
            x_bounds.append(find_min_valley(col_proj, int(center - w * 0.09), int(center + w * 0.09)))
        x_bounds.append(w)
        for c in range(cols):
            cells.append(sheet.crop((x_bounds[c], y0, x_bounds[c + 1], y1)))
    return cells


def trim_cutout(cutout: Image.Image, pad: int = 2, alpha_thresh: int = 20) -> Image.Image:
    arr = np.array(cutout, dtype=np.uint8)
    ys, xs = np.nonzero(arr[..., 3] > alpha_thresh)
    if len(xs) == 0:
        return cutout
    h, w = arr.shape[:2]
    x0 = max(0, int(xs.min()) - pad)
    y0 = max(0, int(ys.min()) - pad)
    x1 = min(w, int(xs.max()) + 1 + pad)
    y1 = min(h, int(ys.max()) + 1 + pad)
    return Image.fromarray(arr[y0:y1, x0:x1], mode="RGBA")


def find_torso_cx(cutout: Image.Image, alpha_thresh: int = 28) -> float:
    """
    Estimate torso/body horizontal centroid ignoring thin weapon tips, floating runes,
    and held lanterns by picking the widest contiguous opaque run on each row in the
    chest-to-hips vertical band and taking the median midpoint.
    """
    alpha = np.array(cutout, dtype=np.uint8)[..., 3] > alpha_thresh
    h, w = alpha.shape
    y0 = max(0, int(round(h * 0.30)))
    y1 = min(h, int(round(h * 0.68)))
    mids: list[float] = []
    for y in range(y0, y1):
        row = alpha[y]
        xs = np.nonzero(row)[0]
        if len(xs) == 0:
            continue
        # Find widest contiguous run
        splits = np.where(np.diff(xs) > 2)[0] + 1
        runs = np.split(xs, splits)
        best = max(runs, key=len)
        mids.append(0.5 * (float(best[0]) + float(best[-1])))
    if not mids:
        _, xs = np.nonzero(alpha)
        return float(np.mean(xs)) if len(xs) else w * 0.5
    return float(np.median(mids))


def find_bottom_pixel(cutout: Image.Image, alpha_thresh: int = 24) -> int:
    alpha = np.array(cutout, dtype=np.uint8)[..., 3] > alpha_thresh
    ys, _ = np.nonzero(alpha)
    return int(ys.max()) if len(ys) else cutout.height - 1


def find_top_pixel(cutout: Image.Image, alpha_thresh: int = 24) -> int:
    alpha = np.array(cutout, dtype=np.uint8)[..., 3] > alpha_thresh
    ys, _ = np.nonzero(alpha)
    return int(ys.min()) if len(ys) else 0


def find_boat_hull_keel_and_cx(cutout: Image.Image, is_side: bool, alpha_thresh: int = 24) -> tuple[int, float]:
    """
    Detect the boat hull's waterline keel Y and body X centroid while ignoring thin
    plunging oars below the keel (side view) and outer oar blades (bow/stern).
    """
    alpha = np.array(cutout, dtype=np.uint8)[..., 3] > alpha_thresh
    h, w = alpha.shape
    ys, xs = np.nonzero(alpha)
    if len(ys) == 0:
        return h - 1, w * 0.5
    if is_side:
        row_widths = alpha.sum(axis=1)
        max_rw = int(row_widths.max())
        keel_rows = np.nonzero(row_widths >= int(round(max_rw * 0.35)))[0]
        keel_y = int(keel_rows.max()) if len(keel_rows) else int(ys.max())
        hull_band = alpha[: keel_y + 1, :]
        # Lower hull band (wide solid boat body, excluding raised oars above)
        low_y0 = max(0, keel_y - max(12, int(round(0.32 * h))))
        _, hx = np.nonzero(hull_band[low_y0 : keel_y + 1, :])
        hull_cx = float(np.median(hx)) if len(hx) else w * 0.5
        return keel_y, hull_cx
    else:
        # Bow & stern V-keels sit at bottom-center; widest contiguous hull run gives center X
        keel_y = int(ys.max())
        y0 = max(0, int(round(h * 0.38)))
        y1 = min(h, int(round(h * 0.85)))
        mids: list[float] = []
        for y in range(y0, y1):
            rxs = np.nonzero(alpha[y])[0]
            if len(rxs) == 0:
                continue
            splits = np.where(np.diff(rxs) > 3)[0] + 1
            runs = np.split(rxs, splits)
            best = max(runs, key=len)
            mids.append(0.5 * (float(best[0]) + float(best[-1])))
        hull_cx = float(np.median(mids)) if mids else w * 0.5
        return keel_y, hull_cx


def punch_trapped_bg_pockets(
    cutout: Image.Image,
    lum_thresh: float = 228.0,
    sat_thresh: float = 0.065,
    min_px: int = 3,
    soft_unmult: bool = True,
) -> Image.Image:
    """
    Punch near-white low-saturation background pockets trapped inside harp strings,
    lantern rings, elbows, and weapon gaps, then softly un-multiply the 1px fringe
    bordering the punched pixels so zero white halos remain on dark backgrounds.
    """
    rgba = np.array(cutout, dtype=np.uint8)
    f = rgba[..., :3].astype(np.float32)
    alpha = rgba[..., 3].astype(np.float32) / 255.0
    lum = 0.299 * f[..., 0] + 0.587 * f[..., 1] + 0.114 * f[..., 2]
    cmax = np.max(f, axis=2)
    cmin = np.min(f, axis=2)
    sat = np.where(cmax > 1.0, (cmax - cmin) / np.maximum(cmax, 1.0), 0.0)

    cand = (alpha > 0.08) & (lum > lum_thresh) & (sat < sat_thresh)
    h, w = cand.shape
    visited = np.zeros((h, w), dtype=bool)
    punched_mask = np.zeros((h, w), dtype=bool)
    ys, xs = np.nonzero(cand)
    for sy, sx in zip(ys.tolist(), xs.tolist()):
        if visited[sy, sx]:
            continue
        comp = [(sy, sx)]
        visited[sy, sx] = True
        idx = 0
        while idx < len(comp):
            py, px = comp[idx]
            idx += 1
            for ny, nx in ((py - 1, px), (py + 1, px), (py, px - 1), (py, px + 1)):
                if 0 <= ny < h and 0 <= nx < w and cand[ny, nx] and not visited[ny, nx]:
                    visited[ny, nx] = True
                    comp.append((ny, nx))
        if len(comp) >= min_px:
            for py, px in comp:
                punched_mask[py, px] = True

    if not np.any(punched_mask):
        return cutout

    alpha[punched_mask] = 0.0
    if soft_unmult:
        p = np.pad(punched_mask, 1, mode="constant", constant_values=False)
        dil = p[1:-1, 1:-1] | p[:-2, 1:-1] | p[2:, 1:-1] | p[1:-1, :-2] | p[1:-1, 2:]
        fringe = (~punched_mask) & dil & (alpha > 0.08) & (sat < 0.14) & (lum > 145.0)
        if np.any(fringe):
            a_est = np.clip((236.0 - lum[fringe]) / 100.0, 0.0, 1.0)
            alpha[fringe] = np.minimum(alpha[fringe], a_est)
            a_safe = np.maximum(a_est, 0.25)[:, None]
            f[fringe] = np.clip((f[fringe] - (1.0 - a_est[:, None]) * 254.0) / a_safe, 0.0, 255.0)

    out = np.dstack([np.clip(f, 0, 255).astype(np.uint8), np.clip(alpha * 255.0, 0, 255).astype(np.uint8)])
    out = edge_bleed_rgba(out, passes=3, alpha_thresh=18)
    return Image.fromarray(out, mode="RGBA")


def clean_cell_cutout(
    raw_cell: Image.Image,
    preserve_glow: str,
    min_pocket_px: int,
    remove_slivers: bool = True,
) -> Image.Image:
    cut = extract_white_bg_cutout(
        raw_cell,
        open_holes=False,
        preserve_glow=preserve_glow,
        trim=False,
        pad=0,
    )
    if remove_slivers:
        cut = remove_border_slivers(cut, border_px=8, max_frac=0.03)
    cut = remove_interior_white_pockets(cut, min_px=min_pocket_px)
    # Catch slightly anti-aliased neutral #e4e4e4..#f5f5f5 trapped pockets (harp strings, armor/weapon gaps)
    # Keep glow cores safe by restricting to strictly neutral low-saturation pixels (sat < 0.065)
    cut = punch_trapped_bg_pockets(
        cut,
        lum_thresh=222.0 if preserve_glow != "amber" else 238.0,
        sat_thresh=0.065 if preserve_glow != "amber" else 0.04,
        min_px=3 if min_pocket_px <= 10 else max(5, min_pocket_px // 2),
    )
    cut = trim_cutout(cut, pad=2, alpha_thresh=18)
    return cut


def make_qa_preview(
    sheet: Image.Image,
    cols: int,
    rows: int,
    anchor_y: int,
    out_path: Path,
) -> None:
    """Render RGBA sheet over dark Atlantic slate-teal checkerboard with alignment guides."""
    sw, sh = sheet.size
    tile = 16
    yy, xx = np.mgrid[0:sh, 0:sw]
    checker = ((xx // tile) + (yy // tile)) % 2
    bg = np.where(
        checker[..., None] == 0,
        np.array([32, 46, 54], dtype=np.uint8),
        np.array([48, 66, 76], dtype=np.uint8),
    )
    bg_im = Image.fromarray(bg, mode="RGB").convert("RGBA")
    bg_im.alpha_composite(sheet)
    draw = ImageDraw.Draw(bg_im)
    for r in range(rows):
        y0 = r * CELL_H
        draw.line([(0, y0), (sw, y0)], fill=(255, 80, 80, 180), width=1)
        ay = y0 + anchor_y
        draw.line([(0, ay), (sw, ay)], fill=(80, 255, 130, 220), width=1)
    for c in range(cols):
        x0 = c * CELL_W
        draw.line([(x0, 0), (x0, sh)], fill=(255, 80, 80, 180), width=1)
        cx = x0 + CELL_W // 2
        draw.line([(cx, 0), (cx, sh)], fill=(80, 220, 255, 160), width=1)
    out_path.parent.mkdir(parents=True, exist_ok=True)
    bg_im.convert("RGB").save(out_path)


def build_hero_sheet(spec: dict[str, Any], raw_dir: Path, qa_dir: Path | None) -> dict[str, Any]:
    char_id = spec["id"]
    raw_path = resolve_raw(raw_dir, spec["raw"])
    sheet_raw = Image.open(raw_path)
    raw_cells = split_grid_adaptive(sheet_raw, cols=4, rows=3)
    assert len(raw_cells) == 12, f"{char_id}: expected 12 cells, got {len(raw_cells)}"

    cutouts: list[Image.Image] = []
    torso_cxs: list[float] = []
    bot_ys: list[int] = []
    top_ys: list[int] = []

    for cell in raw_cells:
        cut = clean_cell_cutout(
            cell,
            preserve_glow=spec["preserve_glow"],
            min_pocket_px=spec["min_pocket_px"],
        )
        cutouts.append(cut)
        torso_cxs.append(find_torso_cx(cut))
        bot_ys.append(find_bottom_pixel(cut))
        top_ys.append(find_top_pixel(cut))

    # Uniform head-to-boot scale across ALL 12 frames (no zoom jitter between idle/walk/turn)
    heights = [b - t + 1 for t, b in zip(top_ys, bot_ys)]
    max_h = max(heights)
    max_left = max(cx for cx in torso_cxs)
    max_right = max(cut.width - cx for cut, cx in zip(cutouts, torso_cxs))

    # Account for edge-padded width around torso center so no frame ever clips horizontally
    usable_h = CELL_H - HERO_FOOT_MARGIN - HERO_TOP_MARGIN
    usable_half_w = (CELL_W * 0.5) - HERO_SIDE_MARGIN
    scale_h = usable_h / float(max(1, max_h))
    scale_w = usable_half_w / float(max(1.0, max_left, max_right))
    uniform_scale = min(scale_h, scale_w)

    foot_y_target = CELL_H - HERO_FOOT_MARGIN  # strictly y = 246
    out_sheet = Image.new("RGBA", (CELL_W * 4, CELL_H * 3), (0, 0, 0, 0))

    min_top_seen = CELL_H
    max_bot_seen = 0
    for idx, cut in enumerate(cutouts):
        col = idx % 4
        row = idx // 4
        nw = max(8, int(round(cut.width * uniform_scale)))
        nh = max(8, int(round(cut.height * uniform_scale)))
        resized = cut.resize((nw, nh), Image.Resampling.LANCZOS)

        # Re-measure exact resized torso X and bottom foot Y so integer rounding never causes 1-2px drift
        r_cx = find_torso_cx(resized)
        r_bot = find_bottom_pixel(resized)
        ox = int(round((CELL_W * 0.5) - r_cx))
        oy = foot_y_target - r_bot

        # Guard against rare 1px edge overrun
        r_alpha = np.array(resized, dtype=np.uint8)[..., 3] > 24
        rys, rxs = np.nonzero(r_alpha)
        if ox + int(rxs.min()) < 2:
            ox = 2 - int(rxs.min())
        if ox + int(rxs.max()) > CELL_W - 3:
            ox = (CELL_W - 3) - int(rxs.max())
        if oy + int(rys.min()) < 2:
            oy = 2 - int(rys.min())

        cell_canvas = Image.new("RGBA", (CELL_W, CELL_H), (0, 0, 0, 0))
        cell_canvas.paste(resized, (ox, oy), resized)
        cell_arr = np.array(cell_canvas, dtype=np.uint8)
        cys, cxs = np.nonzero(cell_arr[..., 3] > 24)
        min_top_seen = min(min_top_seen, int(cys.min()))
        max_bot_seen = max(max_bot_seen, int(cys.max()))
        assert int(cys.min()) >= 1 and int(cys.max()) <= CELL_H - 2, (
            f"{char_id} cell r{row}c{col} vertical clip: [{cys.min()}, {cys.max()}]"
        )
        assert int(cxs.min()) >= 1 and int(cxs.max()) <= CELL_W - 2, (
            f"{char_id} cell r{row}c{col} horizontal clip: [{cxs.min()}, {cxs.max()}]"
        )

        # Bleed RGB strictly inside each cell so neighboring frames never contaminate each other
        cell_arr = edge_bleed_rgba(cell_arr, passes=4, alpha_thresh=18)
        out_sheet.paste(Image.fromarray(cell_arr, mode="RGBA"), (col * CELL_W, row * CELL_H))

    out_dir = PUBLIC_DIR / "characters" / char_id
    out_dir.mkdir(parents=True, exist_ok=True)
    sheet_path = out_dir / "overworld_sheet.webp"
    sz_bytes, used_q = save_webp_under_budget(
        out_sheet,
        sheet_path,
        HERO_MAX_BYTES,
        qualities=((88, 90), (84, 86), (80, 82), (76, 78), (72, 74), (68, 70), (64, 68)),
    )
    assert sz_bytes <= HERO_MAX_BYTES, f"{char_id} overworld_sheet.webp exceeds 140 KB ({sz_bytes} bytes)"

    manifest = {
        "id": char_id,
        "uvOrigin": "top-left",
        "cols": 4,
        "rows": 3,
        "sizeM": [1.85, 2.55],
        "directions": {"side": 0, "front": 1, "back": 2},
        "idleCol": 0,
        "walkSequence": [1, 2, 3, 2],
    }
    manifest_path = out_dir / "overworld_manifest.json"
    manifest_path.write_text(json.dumps(manifest, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")

    if qa_dir is not None:
        make_qa_preview(out_sheet, cols=4, rows=3, anchor_y=foot_y_target, out_path=qa_dir / f"{char_id}_qa.png")

    print(
        f"  hero/{char_id:14s}: {out_sheet.width}x{out_sheet.height} "
        f"{sz_bytes / 1024:6.1f} KB (q={used_q}, scale={uniform_scale:.3f}, "
        f"top>={min_top_seen}, foot={max_bot_seen})"
    )
    return {"id": char_id, "bytes": sz_bytes, "quality": used_q, "scale": round(uniform_scale, 4)}


def build_boat_sheet(spec: dict[str, Any], raw_dir: Path, qa_dir: Path | None) -> dict[str, Any]:
    raw_path = resolve_raw(raw_dir, spec["raw"])
    sheet_raw = Image.open(raw_path)
    raw_cells = split_grid_adaptive(sheet_raw, cols=4, rows=2)
    assert len(raw_cells) == 8, f"boat: expected 8 cells, got {len(raw_cells)}"

    cutouts: list[Image.Image] = []
    keel_ys: list[int] = []
    hull_cxs: list[float] = []
    above_hs: list[int] = []
    below_hs: list[int] = []

    for idx, cell in enumerate(raw_cells):
        is_side = idx < 4
        cut = clean_cell_cutout(
            cell,
            preserve_glow=spec["preserve_glow"],
            min_pocket_px=spec["min_pocket_px"],
        )
        keel_y, hull_cx = find_boat_hull_keel_and_cx(cut, is_side=is_side)
        top_y = find_top_pixel(cut)
        bot_y = find_bottom_pixel(cut)
        cutouts.append(cut)
        keel_ys.append(keel_y)
        hull_cxs.append(hull_cx)
        above_hs.append(keel_y - top_y)
        below_hs.append(bot_y - keel_y)

    waterline_y = CELL_H - int(spec["waterline_margin"])  # y = 200
    max_above = max(above_hs)
    max_below = max(below_hs)
    max_left = max(cx for cx in hull_cxs)
    max_right = max(cut.width - cx for cut, cx in zip(cutouts, hull_cxs))

    scale_above = (waterline_y - 8) / float(max(1, max_above))
    scale_below = (CELL_H - waterline_y - 5) / float(max(1, max_below))
    scale_w = ((CELL_W * 0.5) - 6) / float(max(1.0, max_left, max_right))
    uniform_scale = min(scale_above, scale_below, scale_w)

    out_sheet = Image.new("RGBA", (CELL_W * 4, CELL_H * 2), (0, 0, 0, 0))
    for idx, cut in enumerate(cutouts):
        col = idx % 4
        row = idx // 4
        is_side = row == 0
        nw = max(8, int(round(cut.width * uniform_scale)))
        nh = max(8, int(round(cut.height * uniform_scale)))
        resized = cut.resize((nw, nh), Image.Resampling.LANCZOS)

        r_keel_y, r_cx = find_boat_hull_keel_and_cx(resized, is_side=is_side)
        ox = int(round((CELL_W * 0.5) - r_cx))
        oy = waterline_y - r_keel_y

        r_alpha = np.array(resized, dtype=np.uint8)[..., 3] > 24
        rys, rxs = np.nonzero(r_alpha)
        if ox + int(rxs.min()) < 2:
            ox = 2 - int(rxs.min())
        if ox + int(rxs.max()) > CELL_W - 3:
            ox = (CELL_W - 3) - int(rxs.max())
        if oy + int(rys.min()) < 2:
            oy = 2 - int(rys.min())
        if oy + int(rys.max()) > CELL_H - 3:
            oy = (CELL_H - 3) - int(rys.max())

        cell_canvas = Image.new("RGBA", (CELL_W, CELL_H), (0, 0, 0, 0))
        cell_canvas.paste(resized, (ox, oy), resized)
        cell_arr = np.array(cell_canvas, dtype=np.uint8)
        cys, cxs = np.nonzero(cell_arr[..., 3] > 24)
        print(
            f"    boat r{row}c{col}: x=[{int(cxs.min()):3d},{int(cxs.max()):3d}] "
            f"y=[{int(cys.min()):3d},{int(cys.max()):3d}] keel_y={oy + r_keel_y}"
        )
        assert int(cys.min()) >= 1 and int(cys.max()) <= CELL_H - 2, (
            f"boat cell r{row}c{col} vertical clip: [{cys.min()}, {cys.max()}]"
        )
        assert int(cxs.min()) >= 1 and int(cxs.max()) <= CELL_W - 2, (
            f"boat cell r{row}c{col} horizontal clip: [{cxs.min()}, {cxs.max()}]"
        )

        cell_arr = edge_bleed_rgba(cell_arr, passes=4, alpha_thresh=18)
        out_sheet.paste(Image.fromarray(cell_arr, mode="RGBA"), (col * CELL_W, row * CELL_H))

    out_dir = PUBLIC_DIR / "characters" / "boat"
    out_dir.mkdir(parents=True, exist_ok=True)
    sheet_path = out_dir / "boat_sheet.webp"
    sz_bytes, used_q = save_webp_under_budget(
        out_sheet,
        sheet_path,
        BOAT_MAX_BYTES,
        qualities=((88, 90), (84, 86), (80, 82), (76, 78), (72, 74), (68, 70), (64, 68)),
    )
    assert sz_bytes <= BOAT_MAX_BYTES, f"boat_sheet.webp exceeds 110 KB ({sz_bytes} bytes)"

    manifest = {
        "id": "boat",
        "uvOrigin": "top-left",
        "cols": 4,
        "rows": 2,
        "sizeM": [4.4, 3.1],
        "sideRow": 0,
        "sideFrames": 4,
        "bowRow": 1,
        "bowCols": [0, 1],
        "sternRow": 1,
        "sternCols": [2, 3],
    }
    manifest_path = out_dir / "boat_manifest.json"
    manifest_path.write_text(json.dumps(manifest, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")

    if qa_dir is not None:
        make_qa_preview(out_sheet, cols=4, rows=2, anchor_y=waterline_y, out_path=qa_dir / "boat_qa.png")

    print(
        f"  boat/{'boat':14s}: {out_sheet.width}x{out_sheet.height} "
        f"{sz_bytes / 1024:6.1f} KB (q={used_q}, scale={uniform_scale:.3f}, waterline_y={waterline_y})"
    )
    return {"id": "boat", "bytes": sz_bytes, "quality": used_q, "scale": round(uniform_scale, 4), "waterline_y": waterline_y}


def main() -> None:
    parser = argparse.ArgumentParser(description="Build BD overworld sprite sheets and Breton rowboat sheet")
    parser.add_argument("--raw-dir", type=Path, default=DEFAULT_RAW_DIR, help="Directory containing raw generated sheets")
    parser.add_argument("--qa-dir", type=Path, default=None, help="Optional directory to save dark-checker QA previews")
    args = parser.parse_args()

    print("=== Building 4 Hero Overworld Sheets (1024x768 RGBA <= 140 KB) ===")
    for spec in HERO_SPECS:
        build_hero_sheet(spec, args.raw_dir, args.qa_dir)

    print("\n=== Building Breton Rowboat Sheet (1024x512 RGBA <= 110 KB) ===")
    build_boat_sheet(BOAT_SPEC, args.raw_dir, args.qa_dir)
    print("\nAll 5 sprite sheets exported successfully!")


if __name__ == "__main__":
    main()
