#!/usr/bin/env python3
"""
Pass 2 BD Overhaul sprite & marker builder for Penn-ar-Bed Crozon.

Reads untouched baseline sprite sheets directly from `git show HEAD:...` so it is
100% reproducible regardless of working-tree state, splices repaired generated cells,
strictly centers every hero/boat cell to cx=128.0, builds the inhabited rigged
`boat_parts.webp` (1024x512 RGBA <= 110 KiB) + `boat_parts_manifest.json`, repairs
the fallback `boat_sheet.webp` + `boat_manifest.json`, and builds
`bd_markers_sheet.webp` (512x256 RGBA <= 45 KiB).

Outputs:
  - public/characters/{garde-menhir,passeur-ecume,barde-tisseur,ombrier-yeun}/overworld_sheet.webp
    + overworld_manifest.json
  - public/characters/boat/boat_parts.webp + boat_parts_manifest.json
  - public/characters/boat/boat_sheet.webp + boat_manifest.json
  - public/biomes/crozon_coast/bd_markers_sheet.webp
"""

from __future__ import annotations

import argparse
import io
import json
import math
import subprocess
import sys
from pathlib import Path
from typing import Any

import numpy as np
from PIL import Image, ImageDraw, ImageFilter

REPO_ROOT = Path(__file__).resolve().parent.parent
PUBLIC_DIR = REPO_ROOT / "public"
DEFAULT_RAW_DIR = Path("/home/antigravity/.gemini/jetski/brain/b41e28b4fdb238d3295188c594604ad7")

sys.path.insert(0, str(REPO_ROOT / "scripts"))
from build_sprite_sheets import (  # noqa: E402
    clean_cell_cutout,
    find_bottom_pixel,
    find_top_pixel,
    make_qa_preview,
    punch_trapped_bg_pockets,
    trim_cutout,
)
from process_bd_art import (  # noqa: E402
    edge_bleed_rgba,
    save_webp_under_budget,
)

CELL = 256
MARKER_CELL = 128
HERO_FOOT_Y = 246
HERO_TOP_MARGIN = 8
HERO_SIDE_MARGIN = 4
HERO_MAX_BYTES = 140 * 1024
BOAT_MAX_BYTES = 110 * 1024
MARKER_MAX_BYTES = 45 * 1024
INK_RGB = (13, 17, 20)  # #0d1114 Franco-Belgian BD ink


def load_git_head_image(rel_path: str) -> Image.Image:
    raw = subprocess.check_output(["git", "show", f"HEAD:{rel_path}"], cwd=REPO_ROOT)
    return Image.open(io.BytesIO(raw)).convert("RGBA")


def find_raw_file(raw_dir: Path, prefix: str) -> Path:
    matches = sorted(raw_dir.glob(f"{prefix}_*.jpg")) + sorted(raw_dir.glob(f"{prefix}_*.png"))
    if not matches:
        exact = raw_dir / prefix
        if exact.exists():
            return exact
        raise FileNotFoundError(f"Raw asset with prefix '{prefix}' not found in {raw_dir}")
    return matches[-1]


def slice_sheet_cell(sheet: Image.Image, row: int, col: int, cell_w: int = CELL, cell_h: int = CELL) -> Image.Image:
    return sheet.crop((col * cell_w, row * cell_h, (col + 1) * cell_w, (row + 1) * cell_h)).copy()


def clean_existing_rgba_cell(cell: Image.Image, alpha_thresh: int = 18) -> Image.Image:
    """Zero out RGB bleed in transparent padding and trim to tight opaque bounds."""
    arr = np.array(cell.convert("RGBA"), dtype=np.uint8)
    arr[arr[..., 3] < alpha_thresh, 3] = 0
    return trim_cutout(Image.fromarray(arr, mode="RGBA"), pad=2, alpha_thresh=alpha_thresh)


def clean_barde_harp_pockets(cut: Image.Image) -> Image.Image:
    """Punch stray neutral white pixels trapped between barde-tisseur's harp strings (below glowing rune)."""
    w, h = cut.size
    x0 = int(w * 0.58)
    y0 = int(h * 0.11)  # Skip cyan glowing rune floating above harp
    y1 = int(h * 0.42)
    crop = cut.crop((x0, y0, w, y1))
    cleaned = punch_trapped_bg_pockets(crop, lum_thresh=172.0, sat_thresh=0.13, min_px=1, soft_unmult=True)
    out = cut.copy()
    out.paste(cleaned, (x0, y0))
    return out


def clean_raw_cutout(
    raw_path: Path,
    preserve_glow: str = "none",
    min_pocket_px: int = 12,
    strip_baseline_wings: bool = False,
    protect_steel: bool = False,
) -> Image.Image:
    raw = Image.open(raw_path).convert("RGB")
    if protect_steel:
        from process_bd_art import extract_white_bg_cutout, remove_border_slivers
        cut = extract_white_bg_cutout(raw, open_holes=False, preserve_glow="cyan", trim=False, pad=0)
        cut = remove_border_slivers(cut, border_px=8, max_frac=0.03)
        # Do NOT punch interior highlights on passeur-ecume's steel cutlass blade!
        cut = trim_cutout(cut, pad=2, alpha_thresh=18)
    else:
        cut = clean_cell_cutout(raw, preserve_glow=preserve_glow, min_pocket_px=min_pocket_px, remove_slivers=True)
    if strip_baseline_wings:
        # Remove thin stray horizontal black drafting lines jutting beyond the cloak hem on seated rowers
        arr = np.array(cut, dtype=np.uint8)
        alpha = arr[..., 3] > 24
        h, w = alpha.shape
        ref_y0 = max(0, int(h * 0.72))
        ref_y1 = max(ref_y0 + 1, int(h * 0.85))
        ref_xs = np.nonzero(alpha[ref_y0:ref_y1, :])[1]
        if len(ref_xs):
            body_x0 = int(ref_xs.min())
            body_x1 = int(ref_xs.max())
            tail_y0 = int(h * 0.89)
            for y in range(tail_y0, h):
                if body_x0 > 1:
                    arr[y, : body_x0 - 1, 3] = 0
                if body_x1 < w - 2:
                    arr[y, body_x1 + 2 :, 3] = 0
            while arr.shape[0] > 16:
                last_xs = np.nonzero(arr[-1, :, 3] > 24)[0]
                if len(last_xs) == 0:
                    arr = arr[:-1]
                    continue
                prev_xs = np.nonzero(arr[-6, :, 3] > 24)[0]
                if len(prev_xs) and ((last_xs.min() < prev_xs.min() - 6) or (last_xs.max() > prev_xs.max() + 6)):
                    arr = arr[:-1]
                    continue
                break
            cut = trim_cutout(Image.fromarray(arr, mode="RGBA"), pad=2, alpha_thresh=20)
    return cut


def find_spine_cx(cutout: Image.Image, alpha_thresh: int = 32) -> float:
    """
    Robustly locate a character's vertical body/torso centerline while ignoring
    weapons sticking out sideways (sabre, harp-staff, sickle, warhammer head) and
    billowing capes trailing behind in side view.
    """
    alpha = (np.array(cutout, dtype=np.uint8)[..., 3] > alpha_thresh).astype(np.float32)
    h, w = alpha.shape
    if float(alpha.sum()) < 10.0:
        return w * 0.5

    y0 = int(round(h * 0.14))
    y1 = int(round(h * 0.96))
    col_sum = alpha[y0:y1, :].sum(axis=0)
    k_half = max(3, int(round(w * 0.045)))
    kx = np.arange(-k_half, k_half + 1, dtype=np.float32)
    kernel = np.exp(-0.5 * (kx / max(1.0, k_half * 0.55)) ** 2)
    kernel /= kernel.sum()
    smooth = np.convolve(col_sum, kernel, mode="same")

    peak = float(smooth.max())
    if peak <= 1e-3:
        return w * 0.5
    core_xs = np.nonzero(smooth >= peak * 0.82)[0]
    spine_x = float(np.average(core_xs, weights=smooth[core_xs]))

    band_half = max(10, int(round(w * 0.24)))
    bx0 = max(0, int(round(spine_x)) - band_half)
    bx1 = min(w, int(round(spine_x)) + band_half + 1)
    by0 = int(round(h * 0.18))
    by1 = int(round(h * 0.62))
    mids: list[float] = []
    for y in range(by0, by1):
        xs = np.nonzero(alpha[y, bx0:bx1] > 0.5)[0]
        if len(xs) < 6:
            continue
        splits = np.where(np.diff(xs) > 3)[0] + 1
        best = max(np.split(xs, splits), key=len)
        mids.append(bx0 + 0.5 * (float(best[0]) + float(best[-1])))
    if mids:
        return 0.65 * spine_x + 0.35 * float(np.median(mids))
    return spine_x


def find_full_hull_cx_and_keel(
    cutout: Image.Image,
    is_side: bool,
    alpha_thresh: int = 24,
) -> tuple[float, int, int]:
    """
    Compute (hull_cx, hull_keel_y, overall_bottom_y) on a boat cutout.
    Unlike the legacy heuristic (which biased side-view centering toward the raised bow tip),
    this finds the full-width gunwale-to-bilge hull body bounds horizontally (excluding thin
    oar blades protruding beyond the hull) and detects the solid hull keel row vertically
    (excluding plunging oar blades below the keel in side view).
    """
    alpha = np.array(cutout, dtype=np.uint8)[..., 3] > alpha_thresh
    h, w = alpha.shape
    ys, xs = np.nonzero(alpha)
    if len(ys) == 0:
        return w * 0.5, h - 1, h - 1

    overall_bot = int(ys.max())
    if is_side:
        row_widths = alpha.sum(axis=1)
        max_rw = int(row_widths.max())
        # Solid hull body rows are at least 35% of max hull width (ignores plunging oars below & high raised oars above)
        solid_rows = np.nonzero(row_widths >= int(round(max_rw * 0.35)))[0]
        hull_keel_y = int(solid_rows.max()) if len(solid_rows) else overall_bot
        hull_top_y = int(solid_rows.min()) if len(solid_rows) else int(ys.min())
        # Measure horizontal hull center across the widest contiguous horizontal run of each solid hull row
        # (gunwale-to-keel band, NOT just the curved bow bottom!).
        lefts: list[int] = []
        rights: list[int] = []
        for y in range(hull_top_y, hull_keel_y + 1):
            rxs = np.nonzero(alpha[y])[0]
            if len(rxs) < int(round(max_rw * 0.45)):
                continue
            splits = np.where(np.diff(rxs) > 4)[0] + 1
            best = max(np.split(rxs, splits), key=len)
            lefts.append(int(best[0]))
            rights.append(int(best[-1]))
        if lefts:
            hull_cx = 0.5 * (float(np.median(lefts)) + float(np.median(rights)))
        else:
            hull_cx = 0.5 * (float(xs.min()) + float(xs.max()))
        return hull_cx, hull_keel_y, overall_bot

    # Bow / stern symmetrical views: widest contiguous hull band ignores projecting oars
    hull_keel_y = overall_bot
    row_widths = alpha.sum(axis=1)
    max_rw = int(row_widths.max())
    y0 = max(0, int(round(h * 0.25)))
    y1 = min(h, int(round(h * 0.88)))
    mids: list[float] = []
    for y in range(y0, y1):
        rxs = np.nonzero(alpha[y])[0]
        if len(rxs) < int(round(max_rw * 0.30)):
            continue
        splits = np.where(np.diff(rxs) > 4)[0] + 1
        best = max(np.split(rxs, splits), key=len)
        # Ignore thin oar handles sticking way out to one side: take center of wide solid body
        if len(best) >= int(round(max_rw * 0.22)):
            mids.append(0.5 * (float(best[0]) + float(best[-1])))
    hull_cx = float(np.median(mids)) if mids else 0.5 * (float(xs.min()) + float(xs.max()))
    return hull_cx, hull_keel_y, overall_bot


def find_body_metrics_for_hero(cutout: Image.Image, alpha_thresh: int = 28) -> dict[str, float]:
    """Return top, bottom, height, spine_cx, and core torso width."""
    alpha = np.array(cutout, dtype=np.uint8)[..., 3] > alpha_thresh
    ys, xs = np.nonzero(alpha)
    if len(ys) == 0:
        return {"top": 0.0, "bot": float(cutout.height - 1), "h": float(cutout.height), "cx": cutout.width * 0.5}
    top = float(ys.min())
    bot = float(ys.max())
    return {
        "top": top,
        "bot": bot,
        "h": bot - top + 1.0,
        "cx": find_spine_cx(cutout, alpha_thresh=alpha_thresh),
    }


def scale_and_place_hero_cell(
    cutout: Image.Image,
    scale: float,
    foot_y_target: int = HERO_FOOT_Y,
    center_x_target: float = CELL * 0.5,
) -> tuple[Image.Image, dict[str, Any]]:
    nw = max(8, int(round(cutout.width * scale)))
    nh = max(8, int(round(cutout.height * scale)))
    resized = cutout.resize((nw, nh), Image.Resampling.LANCZOS)

    r_cx = find_spine_cx(resized)
    r_bot = find_bottom_pixel(resized)
    ox = int(round(center_x_target - r_cx))
    oy = foot_y_target - r_bot

    r_alpha = np.array(resized, dtype=np.uint8)[..., 3] > 24
    rys, rxs = np.nonzero(r_alpha)
    # Soft edge clamp only when strictly needed to avoid clipping weapons/capes
    if ox + int(rxs.min()) < 2:
        ox = 2 - int(rxs.min())
    if ox + int(rxs.max()) > CELL - 3:
        ox = (CELL - 3) - int(rxs.max())
    if oy + int(rys.min()) < 2:
        oy = 2 - int(rys.min())
    if oy + int(rys.max()) > CELL - 2:
        oy = (CELL - 2) - int(rys.max())

    canvas = Image.new("RGBA", (CELL, CELL), (0, 0, 0, 0))
    canvas.paste(resized, (ox, oy), resized)
    arr = np.array(canvas, dtype=np.uint8)
    cys, cxs = np.nonzero(arr[..., 3] > 24)
    final_cx = find_spine_cx(canvas)
    final_bot = int(cys.max())
    final_top = int(cys.min())
    assert final_top >= 1 and final_bot <= CELL - 2, f"hero vertical clip: [{final_top}, {final_bot}]"
    assert int(cxs.min()) >= 1 and int(cxs.max()) <= CELL - 2, f"hero horizontal clip: [{cxs.min()}, {cxs.max()}]"

    arr = edge_bleed_rgba(arr, passes=4, alpha_thresh=18)
    return Image.fromarray(arr, mode="RGBA"), {
        "cx": round(final_cx, 2),
        "x0": int(cxs.min()),
        "x1": int(cxs.max()),
        "y0": final_top,
        "y1": final_bot,
        "h": final_bot - final_top + 1,
    }


def build_hero_overworld(spec: dict[str, Any], raw_dir: Path, qa_dir: Path | None) -> dict[str, Any]:
    hid = spec["id"]
    preserve_glow = spec["preserve_glow"]
    min_pocket = spec["min_pocket_px"]

    head_sheet = load_git_head_image(f"public/characters/{hid}/overworld_sheet.webp")

    # Assemble 12 source cutouts in (row, col) order: 0=side, 1=front, 2=back
    # Note: walkSequence is [1, 2, 3, 2] -> c1=step A, c2=neutral pass, c3=step B (opposite foot!)
    raw_cutouts: list[Image.Image] = []
    is_new_flags: list[bool] = []
    for r in range(3):
        for c in range(4):
            src = spec["cells"][r][c]
            kind, val = src
            if kind == "head":
                hr, hc = val
                cut = clean_existing_rgba_cell(slice_sheet_cell(head_sheet, hr, hc))
                if hid == "barde-tisseur":
                    cut = clean_barde_harp_pockets(cut)
                is_new_flags.append(False)
            elif kind == "gen":
                raw_path = find_raw_file(raw_dir, val)
                cut = clean_raw_cutout(
                    raw_path,
                    preserve_glow=preserve_glow,
                    min_pocket_px=min_pocket,
                    protect_steel=(hid == "passeur-ecume"),
                )
                is_new_flags.append(True)
            else:
                raise ValueError(f"Unknown cell source: {src}")
            raw_cutouts.append(cut)

    # First normalize every generated cutout's height to match the HEAD idle frame (same row c0)
    # so generated 1024px frames share identical body scale with untouched HEAD frames!
    norm_cutouts: list[Image.Image] = []
    for r in range(3):
        # Measure reference body height from the HEAD sheet's c0 idle frame on this row
        ref_head_c0 = clean_existing_rgba_cell(slice_sheet_cell(head_sheet, r, 0))
        ref_m = find_body_metrics_for_hero(ref_head_c0)
        ref_h = ref_m["h"]
        for c in range(4):
            idx = r * 4 + c
            cut = raw_cutouts[idx]
            if is_new_flags[idx]:
                m = find_body_metrics_for_hero(cut)
                # Preserve slight natural walk-bob ratio (~0.97..1.00) while matching exact head-to-boot height
                scale_to_ref = ref_h / max(1.0, m["h"])
                # Apply tiny height matching for walk frames vs idle c0 so heads never pop vertically
                if c in (1, 3):
                    # Back/front/side walk frames normally ~1-2% shorter due to knee bend, except keep crisp matching
                    scale_to_ref *= spec.get("walk_scale_tweaks", {}).get((r, c), 0.99)
                nw = max(8, int(round(cut.width * scale_to_ref)))
                nh = max(8, int(round(cut.height * scale_to_ref)))
                cut = cut.resize((nw, nh), Image.Resampling.LANCZOS)
            norm_cutouts.append(cut)

    # Compute ONE uniform global scale across all 12 frames so nothing ever clips horizontally or vertically
    metrics = [find_body_metrics_for_hero(cut) for cut in norm_cutouts]
    max_h = max(m["h"] for m in metrics)
    max_left = max(m["cx"] for m in metrics)
    max_right = max(cut.width - m["cx"] for cut, m in zip(norm_cutouts, metrics))

    usable_h = HERO_FOOT_Y - HERO_TOP_MARGIN
    usable_half_w = (CELL * 0.5) - HERO_SIDE_MARGIN
    global_scale = min(usable_h / max(1.0, max_h), usable_half_w / max(1.0, max_left, max_right))

    # Build final 1024x768 sheet
    out_sheet = Image.new("RGBA", (CELL * 4, CELL * 3), (0, 0, 0, 0))
    cell_stats: list[dict[str, Any]] = []
    for idx, cut in enumerate(norm_cutouts):
        r = idx // 4
        c = idx % 4
        cell_img, st = scale_and_place_hero_cell(cut, global_scale, foot_y_target=HERO_FOOT_Y)
        st["cell"] = f"r{r}c{c}"
        cell_stats.append(st)
        out_sheet.paste(cell_img, (c * CELL, r * CELL))

    # Export under <= 140 KiB
    out_dir = PUBLIC_DIR / "characters" / hid
    out_dir.mkdir(parents=True, exist_ok=True)
    sheet_path = out_dir / "overworld_sheet.webp"
    sz_bytes, used_q = save_webp_under_budget(
        out_sheet,
        sheet_path,
        HERO_MAX_BYTES,
        qualities=((86, 88), (82, 86), (78, 84), (74, 82), (70, 80), (66, 78), (62, 74)),
    )
    assert sz_bytes <= HERO_MAX_BYTES, f"{hid} exceeds 140 KiB ({sz_bytes} bytes)"

    # Re-read exported WebP and measure actual final cx jitter & foot y across all 12 cells!
    verify_im = Image.open(sheet_path).convert("RGBA")
    vcxs = []
    vfoots = []
    for r in range(3):
        for c in range(4):
            vc = slice_sheet_cell(verify_im, r, c)
            vcxs.append(find_spine_cx(vc))
            vfoots.append(find_bottom_pixel(vc))
    cx_spread = max(vcxs) - min(vcxs)
    cx_max_err = max(abs(x - 128.0) for x in vcxs)
    foot_spread = max(vfoots) - min(vfoots)

    # Preserve exact manifest contract
    manifest = {
        "id": hid,
        "uvOrigin": "top-left",
        "cols": 4,
        "rows": 3,
        "sizeM": [1.85, 2.55],
        "directions": {"side": 0, "front": 1, "back": 2},
        "idleCol": 0,
        "walkSequence": [1, 2, 3, 2],
    }
    (out_dir / "overworld_manifest.json").write_text(
        json.dumps(manifest, indent=2, ensure_ascii=False) + "\n",
        encoding="utf-8",
    )

    if qa_dir is not None:
        make_qa_preview(out_sheet, cols=4, rows=3, anchor_y=HERO_FOOT_Y, out_path=qa_dir / f"{hid}_pass2_qa.png")

    print(
        f"  hero/{hid:14s}: {out_sheet.width}x{out_sheet.height} "
        f"{sz_bytes / 1024:6.1f} KiB (q={used_q}, scale={global_scale:.3f}, "
        f"spine_cx={min(vcxs):.1f}..{max(vcxs):.1f} maxErr={cx_max_err:.1f}px spread={cx_spread:.1f}px, "
        f"foot={min(vfoots)}..{max(vfoots)} spread={foot_spread}px)"
    )
    return {
        "id": hid,
        "bytes": sz_bytes,
        "kib": round(sz_bytes / 1024, 1),
        "quality": used_q,
        "cx_min": round(min(vcxs), 2),
        "cx_max": round(max(vcxs), 2),
        "cx_max_err": round(cx_max_err, 2),
        "cx_spread": round(cx_spread, 2),
        "foot_min": int(min(vfoots)),
        "foot_max": int(max(vfoots)),
        "cells": cell_stats,
    }


def place_centered_in_cell(
    cutout: Image.Image,
    target_w: int | None = None,
    target_h: int | None = None,
    max_w: int = 236,
    max_h: int = 236,
    cx_fn=None,
    bottom_y: int | None = None,
    center_y: int | None = None,
) -> tuple[Image.Image, dict[str, Any]]:
    cw, ch = cutout.size
    if target_w is not None and target_h is not None:
        s = min(target_w / max(1, cw), target_h / max(1, ch))
    elif target_w is not None:
        s = target_w / max(1, cw)
    elif target_h is not None:
        s = target_h / max(1, ch)
    else:
        s = min(max_w / max(1, cw), max_h / max(1, ch))

    # Clamp to max_w / max_h so nothing ever clips
    s = min(s, max_w / max(1, cw), max_h / max(1, ch))
    nw = max(4, int(round(cw * s)))
    nh = max(4, int(round(ch * s)))
    resized = cutout.resize((nw, nh), Image.Resampling.LANCZOS)

    r_cx = cx_fn(resized) if cx_fn is not None else nw * 0.5
    ox = int(round((CELL * 0.5) - r_cx))
    if bottom_y is not None:
        r_bot = find_bottom_pixel(resized)
        oy = bottom_y - r_bot
    elif center_y is not None:
        r_top = find_top_pixel(resized)
        r_bot = find_bottom_pixel(resized)
        oy = int(round(center_y - 0.5 * (r_top + r_bot)))
    else:
        oy = int(round((CELL - nh) * 0.5))

    r_alpha = np.array(resized, dtype=np.uint8)[..., 3] > 24
    rys, rxs = np.nonzero(r_alpha)
    if ox + int(rxs.min()) < 2:
        ox = 2 - int(rxs.min())
    if ox + int(rxs.max()) > CELL - 3:
        ox = (CELL - 3) - int(rxs.max())
    if oy + int(rys.min()) < 2:
        oy = 2 - int(rys.min())
    if oy + int(rys.max()) > CELL - 3:
        oy = (CELL - 3) - int(rys.max())

    canvas = Image.new("RGBA", (CELL, CELL), (0, 0, 0, 0))
    canvas.paste(resized, (ox, oy), resized)
    arr = np.array(canvas, dtype=np.uint8)
    cys, cxs = np.nonzero(arr[..., 3] > 24)
    arr = edge_bleed_rgba(arr, passes=4, alpha_thresh=18)
    return Image.fromarray(arr, mode="RGBA"), {
        "x0": int(cxs.min()),
        "x1": int(cxs.max()),
        "y0": int(cys.min()),
        "y1": int(cys.max()),
        "bbox_cx": round(0.5 * (int(cxs.min()) + int(cxs.max())), 2),
        "scale": round(s, 4),
    }


def build_boat_parts(raw_dir: Path, qa_dir: Path | None) -> dict[str, Any]:
    """Build Contract 4: boat_parts.webp (1024x512 RGBA <= 110 KiB) + boat_parts_manifest.json."""
    out_sheet = Image.new("RGBA", (CELL * 4, CELL * 2), (0, 0, 0, 0))
    parts_meta: dict[str, Any] = {}

    # --- Row 0: hulls + oar ---
    hull_side_cut = clean_raw_cutout(find_raw_file(raw_dir, "boat_hull_side"), preserve_glow="none", min_pocket_px=14)
    hull_bow_cut = clean_raw_cutout(find_raw_file(raw_dir, "boat_hull_bow"), preserve_glow="none", min_pocket_px=14)
    hull_stern_cut = clean_raw_cutout(find_raw_file(raw_dir, "boat_hull_stern_v3"), preserve_glow="none", min_pocket_px=14)
    oar_cut = clean_raw_cutout(find_raw_file(raw_dir, "boat_oar_blade"), preserve_glow="none", min_pocket_px=12)

    # Row 0 (0,0) hull_side: centered cx=128, keel at y=216, width ~226px (fits generous room for bow post & gunwale)
    hull_keel_y_target = 216
    side_img, side_info = place_centered_in_cell(
        hull_side_cut,
        max_w=230,
        max_h=142,
        cx_fn=lambda im: find_full_hull_cx_and_keel(im, is_side=True)[0],
        bottom_y=hull_keel_y_target,
    )
    out_sheet.paste(side_img, (0 * CELL, 0 * CELL))
    s_arr = np.array(side_img, dtype=np.uint8)[..., 3] > 24
    s_cx, s_keel, _ = find_full_hull_cx_and_keel(side_img, is_side=True)
    # Detect prow stempost tip (topmost pixels on the right 25% of hull)
    right_zone = s_arr[:, int(CELL * 0.72) :]
    ry, rx = np.nonzero(right_zone)
    prow_tip = [round((int(CELL * 0.72) + float(rx[ry == ry.min()].mean())) / CELL, 4), round(float(ry.min()) / CELL, 4)]
    parts_meta["hull_side"] = {
        "uv": [0.0, 0.0, 0.25, 0.5],
        "cx": round(s_cx / CELL, 4),
        "keelNormY": round(s_keel / CELL, 4),
        "seatNormY": round((s_keel - 46) / CELL, 4),
        "prowTipNorm": prow_tip,
        "bboxNorm": [round(side_info["x0"] / CELL, 4), round(side_info["y0"] / CELL, 4), round((side_info["x1"] + 1) / CELL, 4), round((side_info["y1"] + 1) / CELL, 4)],
    }

    # Row 0 (1,0) hull_bow & (2,0) hull_stern: identical height & keel y=216, strictly centered cx=128
    for col, name, cut in [(1, "hull_bow", hull_bow_cut), (2, "hull_stern", hull_stern_cut)]:
        img, info = place_centered_in_cell(
            cut,
            target_h=142,
            max_w=176,
            max_h=146,
            cx_fn=lambda im: find_full_hull_cx_and_keel(im, is_side=False)[0],
            bottom_y=hull_keel_y_target,
        )
        out_sheet.paste(img, (col * CELL, 0 * CELL))
        cx, keel, _ = find_full_hull_cx_and_keel(img, is_side=False)
        parts_meta[name] = {
            "uv": [col * 0.25, 0.0, 0.25, 0.5],
            "cx": round(cx / CELL, 4),
            "keelNormY": round(keel / CELL, 4),
            "seatNormY": round((keel - 58) / CELL, 4),
            "bboxNorm": [round(info["x0"] / CELL, 4), round(info["y0"] / CELL, 4), round((info["x1"] + 1) / CELL, 4), round((info["y1"] + 1) / CELL, 4)],
        }

    # Row 0 (3,0) oar_blade: horizontal, handle grip at left u≈0.14, v≈0.50, blade extending right
    # First orient strictly left-to-right and scale to fit x=[18..236] -> left knob near x=36 (0.14) if desired
    oar_nw = 216
    oar_nh = max(8, int(round(oar_cut.height * (oar_nw / max(1, oar_cut.width)))))
    oar_r = oar_cut.resize((oar_nw, oar_nh), Image.Resampling.LANCZOS)
    oar_canvas = Image.new("RGBA", (CELL, CELL), (0, 0, 0, 0))
    oar_ox = 22  # Grip center sits right around x=36 (~0.14)
    oar_oy = (CELL - oar_nh) // 2
    oar_canvas.paste(oar_r, (oar_ox, oar_oy), oar_r)
    oar_arr = np.array(oar_canvas, dtype=np.uint8)
    oys, oxs = np.nonzero(oar_arr[..., 3] > 24)
    # Grip center: ~16px in from left handle knob, centered vertically on handle pixels
    grip_x = int(oxs.min()) + 14
    gys = np.nonzero(oar_arr[:, grip_x, 3] > 24)[0]
    grip_y = float(np.mean(gys)) if len(gys) else CELL * 0.5
    tip_x = int(oxs.max())
    tys = np.nonzero(oar_arr[:, max(0, tip_x - 4), 3] > 24)[0]
    tip_y = float(np.mean(tys)) if len(tys) else CELL * 0.5
    oar_arr = edge_bleed_rgba(oar_arr, passes=4, alpha_thresh=18)
    out_sheet.paste(Image.fromarray(oar_arr, mode="RGBA"), (3 * CELL, 0 * CELL))
    parts_meta["oar_blade"] = {
        "uv": [0.75, 0.0, 0.25, 0.5],
        "cx": 0.5,
        "handleNorm": [round(grip_x / CELL, 4), round(grip_y / CELL, 4)],
        "bladeTipNorm": [round(tip_x / CELL, 4), round(tip_y / CELL, 4)],
        "bboxNorm": [round(int(oxs.min()) / CELL, 4), round(int(oys.min()) / CELL, 4), round((int(oxs.max()) + 1) / CELL, 4), round((int(oys.max()) + 1) / CELL, 4)],
    }

    # --- Row 1: seated Breton Veilleur rowers + prow lantern ---
    rower_side_cut = clean_raw_cutout(
        find_raw_file(raw_dir, "boat_rower_side"),
        preserve_glow="none",
        min_pocket_px=12,
        strip_baseline_wings=True,
    )
    rower_bow_cut = clean_raw_cutout(
        find_raw_file(raw_dir, "boat_rower_bow"),
        preserve_glow="none",
        min_pocket_px=12,
        strip_baseline_wings=True,
    )
    rower_stern_cut = clean_raw_cutout(
        find_raw_file(raw_dir, "boat_rower_stern"),
        preserve_glow="none",
        min_pocket_px=12,
        strip_baseline_wings=True,
    )
    lantern_cut = clean_raw_cutout(
        find_raw_file(raw_dir, "boat_prow_lantern"),
        preserve_glow="amber",
        min_pocket_px=16,
    )

    rower_bottom_y = 228
    # Keep identical seated torso height (192 px) across side/bow/stern so the watchman never shrinks when turning!
    for col, name, cut in [
        (0, "rower_side", rower_side_cut),
        (1, "rower_bow", rower_bow_cut),
        (2, "rower_stern", rower_stern_cut),
    ]:
        img, info = place_centered_in_cell(
            cut,
            target_h=186,
            max_w=228,
            max_h=198,
            cx_fn=find_spine_cx,
            bottom_y=rower_bottom_y,
        )
        out_sheet.paste(img, (col * CELL, 1 * CELL))
        rcx = find_spine_cx(img)
        parts_meta[name] = {
            "uv": [col * 0.25, 0.5, 0.25, 0.5],
            "cx": round(rcx / CELL, 4),
            "seatOffsetNorm": [0.0, round(rower_bottom_y / CELL, 4)],
            "bboxNorm": [round(info["x0"] / CELL, 4), round(info["y0"] / CELL, 4), round((info["x1"] + 1) / CELL, 4), round((info["y1"] + 1) / CELL, 4)],
        }

    # Row 1 (3,1) prow_lantern: centered symmetrically, hook near top
    lan_img, lan_info = place_centered_in_cell(
        lantern_cut,
        max_w=172,
        max_h=214,
        cx_fn=lambda im: 0.5 * (int(np.nonzero(np.array(im)[..., 3] > 24)[1].min()) + int(np.nonzero(np.array(im)[..., 3] > 24)[1].max())),
        center_y=128,
    )
    out_sheet.paste(lan_img, (3 * CELL, 1 * CELL))
    lan_a = np.array(lan_img, dtype=np.uint8)[..., 3] > 24
    lys, lxs = np.nonzero(lan_a)
    top_xs = lxs[lys == int(lys.min())]
    hook_x = float(np.mean(top_xs))
    parts_meta["prow_lantern"] = {
        "uv": [0.75, 0.5, 0.25, 0.5],
        "cx": 0.5,
        "hookNorm": [round(hook_x / CELL, 4), round(float(lys.min()) / CELL, 4)],
        "flameNorm": [0.5, round((float(lys.min()) + 0.62 * (float(lys.max()) - float(lys.min()))) / CELL, 4)],
        "bboxNorm": [round(lan_info["x0"] / CELL, 4), round(lan_info["y0"] / CELL, 4), round((lan_info["x1"] + 1) / CELL, 4), round((lan_info["y1"] + 1) / CELL, 4)],
    }

    out_dir = PUBLIC_DIR / "characters" / "boat"
    out_dir.mkdir(parents=True, exist_ok=True)
    parts_path = out_dir / "boat_parts.webp"
    sz_bytes, used_q = save_webp_under_budget(
        out_sheet,
        parts_path,
        BOAT_MAX_BYTES,
        qualities=((88, 90), (84, 88), (80, 86), (76, 84), (72, 82), (68, 80)),
    )
    assert sz_bytes <= BOAT_MAX_BYTES, f"boat_parts.webp exceeds 110 KiB ({sz_bytes} bytes)"

    manifest = {
        "uvOrigin": "top-left",
        "atlasSize": [1024, 512],
        "cols": 4,
        "rows": 2,
        "sizeM": [4.6, 3.1],
        "parts": parts_meta,
    }
    (out_dir / "boat_parts_manifest.json").write_text(
        json.dumps(manifest, indent=2, ensure_ascii=False) + "\n",
        encoding="utf-8",
    )

    if qa_dir is not None:
        make_qa_preview(out_sheet, cols=4, rows=2, anchor_y=hull_keel_y_target, out_path=qa_dir / "boat_parts_qa.png")

    print(f"  boat/boat_parts    : 1024x512 {sz_bytes / 1024:6.1f} KiB (q={used_q})")
    for k, v in parts_meta.items():
        extras = []
        if "keelNormY" in v:
            extras.append(f"keel={v['keelNormY']:.3f}")
        if "handleNorm" in v:
            extras.append(f"handle={v['handleNorm']}")
        if "hookNorm" in v:
            extras.append(f"hook={v['hookNorm']}")
        print(f"    {k:13s}: cx={v['cx']:.4f} bbox={v['bboxNorm']} {' '.join(extras)}")

    return {"bytes": sz_bytes, "kib": round(sz_bytes / 1024, 1), "quality": used_q, "parts": parts_meta}


def build_recentered_boat_sheet(qa_dir: Path | None) -> dict[str, Any]:
    """Repair fallback boat_sheet.webp: fix 18.5px horizontal jump on row 0 and record exact keelNormY per cell."""
    head_sheet = load_git_head_image("public/characters/boat/boat_sheet.webp")
    out_sheet = Image.new("RGBA", (CELL * 4, CELL * 2), (0, 0, 0, 0))

    keel_norm_map: dict[str, float] = {}
    keel_norm_grid: list[list[float]] = []
    cxs_seen: list[float] = []
    waterline_y = 200

    # Cutouts & uniform scale across all 8 cells (preserve original relative scale while strictly centering cx=128)
    cuts = []
    metrics = []
    for r in range(2):
        for c in range(4):
            cut = clean_existing_rgba_cell(slice_sheet_cell(head_sheet, r, c))
            hcx, hky, bot = find_full_hull_cx_and_keel(cut, is_side=(r == 0))
            top = find_top_pixel(cut)
            cuts.append(cut)
            metrics.append((hcx, hky, top, bot))

    max_left = max(m[0] for m in metrics)
    max_right = max(cut.width - m[0] for cut, m in zip(cuts, metrics))
    max_above = max(m[1] - m[2] for m in metrics)
    max_below = max(m[3] - m[1] for m in metrics)
    scale = min(
        (waterline_y - 8) / max(1.0, max_above),
        (CELL - waterline_y - 6) / max(1.0, max_below),
        (CELL * 0.5 - 6) / max(1.0, max_left, max_right),
    )

    for r in range(2):
        row_keels: list[float] = []
        for c in range(4):
            idx = r * 4 + c
            cut = cuts[idx]
            is_side = r == 0
            nw = max(8, int(round(cut.width * scale)))
            nh = max(8, int(round(cut.height * scale)))
            resized = cut.resize((nw, nh), Image.Resampling.LANCZOS)
            rcx, rky, _ = find_full_hull_cx_and_keel(resized, is_side=is_side)

            ox = int(round((CELL * 0.5) - rcx))
            oy = waterline_y - rky

            ra = np.array(resized, dtype=np.uint8)[..., 3] > 24
            rys, rxs = np.nonzero(ra)
            if ox + int(rxs.min()) < 2:
                ox = 2 - int(rxs.min())
            if ox + int(rxs.max()) > CELL - 3:
                ox = (CELL - 3) - int(rxs.max())
            if oy + int(rys.min()) < 2:
                oy = 2 - int(rys.min())
            if oy + int(rys.max()) > CELL - 3:
                oy = (CELL - 3) - int(rys.max())

            canvas = Image.new("RGBA", (CELL, CELL), (0, 0, 0, 0))
            canvas.paste(resized, (ox, oy), resized)
            arr = np.array(canvas, dtype=np.uint8)
            fcx, fky, fbot = find_full_hull_cx_and_keel(canvas, is_side=is_side)
            cxs_seen.append(fcx)
            kn = round(fky / CELL, 4)
            keel_norm_map[f"r{r}c{c}"] = kn
            row_keels.append(kn)
            arr = edge_bleed_rgba(arr, passes=4, alpha_thresh=18)
            out_sheet.paste(Image.fromarray(arr, mode="RGBA"), (c * CELL, r * CELL))
        keel_norm_grid.append(row_keels)

    out_dir = PUBLIC_DIR / "characters" / "boat"
    sheet_path = out_dir / "boat_sheet.webp"
    sz_bytes, used_q = save_webp_under_budget(
        out_sheet,
        sheet_path,
        BOAT_MAX_BYTES,
        qualities=((88, 90), (84, 88), (80, 86), (76, 84), (72, 82)),
    )
    assert sz_bytes <= BOAT_MAX_BYTES, f"boat_sheet.webp exceeds 110 KiB ({sz_bytes} bytes)"

    # Verify post-encode centering
    v = Image.open(sheet_path).convert("RGBA")
    vcxs = [
        find_full_hull_cx_and_keel(slice_sheet_cell(v, r, c), is_side=(r == 0))[0]
        for r in range(2)
        for c in range(4)
    ]
    max_cx_err = max(abs(x - 128.0) for x in vcxs)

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
        "keelNormY": keel_norm_map,
        "keelNormYGrid": keel_norm_grid,
    }
    (out_dir / "boat_manifest.json").write_text(
        json.dumps(manifest, indent=2, ensure_ascii=False) + "\n",
        encoding="utf-8",
    )

    if qa_dir is not None:
        make_qa_preview(out_sheet, cols=4, rows=2, anchor_y=waterline_y, out_path=qa_dir / "boat_sheet_pass2_qa.png")

    print(
        f"  boat/boat_sheet    : 1024x512 {sz_bytes / 1024:6.1f} KiB (q={used_q}, scale={scale:.3f}, "
        f"cx={min(vcxs):.1f}..{max(vcxs):.1f} maxErr={max_cx_err:.1f}px)"
    )
    return {
        "bytes": sz_bytes,
        "kib": round(sz_bytes / 1024, 1),
        "quality": used_q,
        "cx_min": round(min(vcxs), 2),
        "cx_max": round(max(vcxs), 2),
        "cx_max_err": round(max_cx_err, 2),
        "keelNormY": keel_norm_map,
    }


def _draw_celtic_rune_glyph(draw: ImageDraw.ImageDraw, cx: float, cy: float, angle: float, r: float, color: tuple[int, int, int, int], width: int, variant: int) -> None:
    """Draw tiny crisp angular carved rune glyph rotated tangent to a ring."""
    ca, sa = math.cos(angle), math.sin(angle)
    tx, ty = -sa, ca

    def pt(u: float, v: float) -> tuple[float, float]:
        return (cx + tx * u * r + ca * v * r, cy + ty * u * r + sa * v * r)

    pats = [
        [((-0.05, -0.9), (-0.05, 0.9)), ((-0.05, -0.6), (0.65, -0.1)), ((-0.05, 0.0), (0.55, 0.5))],
        [((0.0, -0.9), (0.0, 0.9)), ((-0.55, -0.55), (0.0, -0.9)), ((0.55, -0.55), (0.0, -0.9))],
        [((-0.55, -0.75), (0.55, 0.75)), ((-0.55, 0.75), (0.55, -0.75))],
        [((0.0, -0.9), (0.0, 0.9)), ((0.0, -0.9), (0.55, -0.3)), ((0.55, -0.3), (0.0, 0.2))],
        [((-0.45, -0.85), (-0.45, 0.85)), ((0.45, -0.85), (0.45, 0.85)), ((-0.45, -0.25), (0.45, 0.25))],
        [((0.0, -0.95), (0.55, 0.0)), ((0.55, 0.0), (0.0, 0.95)), ((0.0, 0.95), (-0.55, 0.0)), ((-0.55, 0.0), (0.0, -0.95))],
    ]
    for a, b in pats[variant % len(pats)]:
        draw.line([pt(*a), pt(*b)], fill=color, width=width, joint="curve")


def render_ground_rune_cyan(size: int = MARKER_CELL) -> Image.Image:
    """4x supersampled crisp Celtic carved rune ring (#5eead4 glow + #0d1114 BD ink)."""
    ss = 4
    S = size * ss
    c = S * 0.5
    # Soft feathered radial cyan halo behind the carved ring (zero at border!)
    yy, xx = np.mgrid[0:S, 0:S].astype(np.float32)
    dist = np.hypot(xx - c, yy - c) / (S * 0.5)
    ring_band = np.exp(-((dist - 0.67) / 0.16) ** 2)
    halo_a = np.clip(ring_band * 115.0 * np.clip((0.96 - dist) / 0.20, 0.0, 1.0), 0, 255)
    base = np.zeros((S, S, 4), dtype=np.uint8)
    base[..., 0] = 94
    base[..., 1] = 234
    base[..., 2] = 212
    base[..., 3] = halo_a.astype(np.uint8)
    im = Image.fromarray(base, mode="RGBA")
    d = ImageDraw.Draw(im)

    r_out = int(S * 0.41)
    r_mid = int(S * 0.345)
    r_in = int(S * 0.24)
    r_core = int(S * 0.19)

    # Outer & inner dark-ink rings with luminous cyan carved groove between
    d.ellipse([c - r_out, c - r_out, c + r_out, c + r_out], outline=(*INK_RGB, 245), width=16)
    d.ellipse([c - r_out + 8, c - r_out + 8, c + r_out - 8, c + r_out - 8], outline=(94, 234, 212, 245), width=8)
    d.ellipse([c - r_in, c - r_in, c + r_in, c + r_in], outline=(*INK_RGB, 245), width=14)
    d.ellipse([c - r_core, c - r_core, c + r_core, c + r_core], outline=(165, 250, 238, 225), width=5)

    # Subtle carved ring body translucent slate fill
    ring_mask = Image.new("RGBA", (S, S), (0, 0, 0, 0))
    rm = ImageDraw.Draw(ring_mask)
    rm.ellipse([c - r_out + 12, c - r_out + 12, c + r_out - 12, c + r_out - 12], outline=(24, 52, 58, 175), width=int(r_out - r_in - 14))
    im.alpha_composite(ring_mask)

    # 8 cardinal Celtic runes around the ring band
    r_rune = 0.5 * (r_out + r_in) - 1
    for i in range(8):
        ang = i * (math.pi / 4.0) - math.pi * 0.5
        rx = c + math.cos(ang) * r_rune
        ry = c + math.sin(ang) * r_rune
        _draw_celtic_rune_glyph(d, rx, ry, ang, r=19.0, color=(*INK_RGB, 235), width=10, variant=i)
        _draw_celtic_rune_glyph(d, rx, ry, ang, r=19.0, color=(140, 248, 232, 255), width=5, variant=i)

    # 4 cardinal triangular notches jutting slightly from inner ring
    for i in range(4):
        ang = i * (math.pi / 2.0) - math.pi * 0.5
        p0 = (c + math.cos(ang) * (r_core - 22), c + math.sin(ang) * (r_core - 22))
        p1 = (c + math.cos(ang + 0.14) * r_core, c + math.sin(ang + 0.14) * r_core)
        p2 = (c + math.cos(ang - 0.14) * r_core, c + math.sin(ang - 0.14) * r_core)
        d.polygon([p0, p1, p2], fill=(94, 234, 212, 240), outline=(*INK_RGB, 255))

    # Central crisp Breton triskele-style dot + arcs
    d.ellipse([c - 17, c - 17, c + 17, c + 17], fill=(165, 250, 238, 235), outline=(*INK_RGB, 255), width=5)

    out = im.resize((size, size), Image.Resampling.LANCZOS)
    return out


def render_ground_rune_boss(size: int = MARKER_CELL) -> Image.Image:
    """4x supersampled amber-crimson carved boss rune seal (#f59e0b / #dc2626 + #0d1114 ink)."""
    ss = 4
    S = size * ss
    c = S * 0.5
    yy, xx = np.mgrid[0:S, 0:S].astype(np.float32)
    dist = np.hypot(xx - c, yy - c) / (S * 0.5)
    halo_a = np.clip(np.exp(-((dist - 0.58) / 0.21) ** 2) * 140.0 * np.clip((0.94 - dist) / 0.20, 0.0, 1.0), 0, 255)
    base = np.zeros((S, S, 4), dtype=np.uint8)
    base[..., 0] = 225
    base[..., 1] = 65
    base[..., 2] = 42
    base[..., 3] = halo_a.astype(np.uint8)
    im = Image.fromarray(base, mode="RGBA")
    d = ImageDraw.Draw(im)

    # 8 outer spiked seal points with generous inner margin (never clips cell border!)
    r_tip = S * 0.43
    r_val = S * 0.35
    star_pts = []
    for i in range(16):
        ang = i * (math.pi / 8.0) - math.pi * 0.5
        rr = r_tip if i % 2 == 0 else r_val
        star_pts.append((c + math.cos(ang) * rr, c + math.sin(ang) * rr))
    d.polygon(star_pts, fill=(*INK_RGB, 255))
    inner_star_pts = [
        (c + math.cos(i * (math.pi / 8.0) - math.pi * 0.5) * ((r_tip - 10) if i % 2 == 0 else (r_val - 9)),
         c + math.sin(i * (math.pi / 8.0) - math.pi * 0.5) * ((r_tip - 10) if i % 2 == 0 else (r_val - 9)))
        for i in range(16)
    ]
    d.polygon(inner_star_pts, fill=(135, 32, 28, 225))

    r_out = int(S * 0.365)
    r_in = int(S * 0.22)
    d.ellipse([c - r_out, c - r_out, c + r_out, c + r_out], outline=(*INK_RGB, 255), width=14)
    d.ellipse([c - r_out + 7, c - r_out + 7, c + r_out - 7, c + r_out - 7], outline=(245, 158, 11, 250), width=7)
    d.ellipse([c - r_in, c - r_in, c + r_in, c + r_in], fill=(82, 20, 20, 175), outline=(*INK_RGB, 255), width=14)
    d.ellipse([c - r_in + 6, c - r_in + 6, c + r_in - 6, c + r_in - 6], outline=(239, 68, 68, 245), width=6)

    # Inner diamond seal star
    for rot in (0.0, math.pi * 0.25):
        pts = [(c + math.cos(rot + k * math.pi * 0.5) * (r_in - 16), c + math.sin(rot + k * math.pi * 0.5) * (r_in - 16)) for k in range(4)]
        d.polygon(pts, outline=(245, 180, 72, 235), width=5)

    # 8 carved runes in outer annulus
    r_rune = 0.5 * (r_out + r_in)
    for i in range(8):
        ang = i * (math.pi / 4.0) - math.pi * 0.5 + math.pi / 8.0
        rx = c + math.cos(ang) * r_rune
        ry = c + math.sin(ang) * r_rune
        _draw_celtic_rune_glyph(d, rx, ry, ang, r=16.0, color=(*INK_RGB, 240), width=9, variant=i + 2)
        _draw_celtic_rune_glyph(d, rx, ry, ang, r=16.0, color=(255, 198, 92, 255), width=4, variant=i + 2)

    # Glowing amber-crimson core eye
    d.ellipse([c - 20, c - 20, c + 20, c + 20], fill=(245, 158, 11, 250), outline=(*INK_RGB, 255), width=6)
    d.ellipse([c - 9, c - 9, c + 9, c + 9], fill=(255, 240, 175, 255))

    return im.resize((size, size), Image.Resampling.LANCZOS)


def render_interact_chevron(size: int = MARKER_CELL) -> Image.Image:
    """8x supersampled crisp hand-inked Breton runic diamond interaction frame with sharp V chevron."""
    ss = 8
    S = size * ss
    c = S * 0.5
    im = Image.new("RGBA", (S, S), (0, 0, 0, 0))

    def diamond(r: float, sx: float = 0.88) -> list[tuple[float, float]]:
        return [(c, c - r), (c + r * sx, c), (c, c + r), (c - r * sx, c)]

    # Subtle outer dark ink shadow halo for contrast against stone & sea
    glow = Image.new("RGBA", (S, S), (0, 0, 0, 0))
    gd = ImageDraw.Draw(glow)
    gd.polygon(diamond(S * 0.43), fill=(13, 17, 20, 125))
    glow = glow.filter(ImageFilter.GaussianBlur(radius=22))
    im.alpha_composite(glow)

    d = ImageDraw.Draw(im)
    # Crisp nested diamond bevel (pure polygons -> razor sharp vertices, zero line-miter artifacts!)
    d.polygon(diamond(S * 0.405), fill=(*INK_RGB, 255))
    d.polygon(diamond(S * 0.376), fill=(242, 191, 86, 255))
    d.polygon(diamond(S * 0.338), fill=(214, 156, 56, 255))
    d.polygon(diamond(S * 0.312), fill=(*INK_RGB, 255))
    d.polygon(diamond(S * 0.284), fill=(18, 32, 38, 195))
    # Subtle thin cyan inner rim highlight
    d.polygon(diamond(S * 0.264), fill=(116, 224, 208, 220))
    d.polygon(diamond(S * 0.246), fill=(18, 32, 38, 175))

    # Crisp corner diamond studs (top/bottom/left/right)
    for px, py in diamond(S * 0.382):
        stud = [(px, py - 34), (px + 28, py), (px, py + 34), (px - 28, py)]
        d.polygon(stud, fill=(*INK_RGB, 255))
        stud_in = [(px, py - 20), (px + 16, py), (px, py + 20), (px - 16, py)]
        d.polygon(stud_in, fill=(255, 236, 178, 255))

    # Clean sharp downward V-chevron polygon (outer ink + warm ivory-gold inner)
    chev_out = [
        (c - 118, c - 46),
        (c - 72, c - 46),
        (c, c + 44),
        (c + 72, c - 46),
        (c + 118, c - 46),
        (c, c + 98),
    ]
    chev_in = [
        (c - 102, c - 36),
        (c - 74, c - 36),
        (c, c + 56),
        (c + 74, c - 36),
        (c + 102, c - 36),
        (c, c + 84),
    ]
    d.polygon(chev_out, fill=(*INK_RGB, 255))
    d.polygon(chev_in, fill=(250, 236, 196, 255))

    # Small glowing cyan diamond jewel nestled inside the upper crook of the V chevron
    j_y = c - 44
    d.polygon([(c, j_y - 38), (c + 30, j_y), (c, j_y + 38), (c - 30, j_y)], fill=(*INK_RGB, 255))
    d.polygon([(c, j_y - 24), (c + 18, j_y), (c, j_y + 24), (c - 18, j_y)], fill=(94, 234, 212, 255))
    d.polygon([(c, j_y - 11), (c + 8, j_y - 2), (c, j_y + 6), (c - 8, j_y - 2)], fill=(225, 255, 248, 255))

    return im.resize((size, size), Image.Resampling.LANCZOS)


def render_contact_ao_radial(size: int = MARKER_CELL) -> Image.Image:
    """Smooth soft radial #0d1114 dark ellipse with strictly feathered zero alpha border."""
    yy, xx = np.mgrid[0:size, 0:size].astype(np.float32)
    cx = (size - 1) * 0.5
    cy = (size - 1) * 0.5
    rx = size * 0.45  # Leaves ~6px strictly zero-alpha border horizontally
    ry = size * 0.37  # Natural grounded elliptical contact shadow
    nd = np.hypot((xx - cx) / rx, (yy - cy) / ry)
    # Smooth C2 quintic radial falloff reaching exact zero at nd >= 1.0
    t = np.clip(1.0 - nd, 0.0, 1.0)
    alpha = (t * t * (3.0 - 2.0 * t)) ** 1.45 * 218.0
    alpha[nd >= 0.99] = 0.0
    rgba = np.zeros((size, size, 4), dtype=np.uint8)
    rgba[..., 0] = INK_RGB[0]
    rgba[..., 1] = INK_RGB[1]
    rgba[..., 2] = INK_RGB[2]
    rgba[..., 3] = np.clip(np.round(alpha), 0, 255).astype(np.uint8)
    return Image.fromarray(rgba, mode="RGBA")


def place_marker_in_cell(cutout: Image.Image, pad: int = 8) -> Image.Image:
    max_dim = MARKER_CELL - 2 * pad
    cw, ch = cutout.size
    s = min(max_dim / max(1, cw), max_dim / max(1, ch))
    nw = max(4, int(round(cw * s)))
    nh = max(4, int(round(ch * s)))
    r = cutout.resize((nw, nh), Image.Resampling.LANCZOS)
    canvas = Image.new("RGBA", (MARKER_CELL, MARKER_CELL), (0, 0, 0, 0))
    ox = (MARKER_CELL - nw) // 2
    oy = (MARKER_CELL - nh) // 2
    canvas.paste(r, (ox, oy), r)
    arr = edge_bleed_rgba(np.array(canvas, dtype=np.uint8), passes=3, alpha_thresh=16)
    return Image.fromarray(arr, mode="RGBA")


def enhance_npc_roast_marker(cell_im: Image.Image) -> Image.Image:
    """
    Boost daylight legibility of cell (0,0) npc_roast_ready:
    - Deepen outer & inner rim ink toward #0d1114 so the golden #f2bf56 lozenge pops off flagstones/fog.
    - Replace the low-contrast pale-brass nib with a razor-sharp 8x supersampled #0d1114 dark-ink
      quill-nib '!' glyph + bold dot (keeping a subtle gold breather hole + slit inside).
    """
    arr = np.array(cell_im.convert("RGBA"), dtype=np.float32)
    h, w, _ = arr.shape
    alpha = arr[..., 3] / 255.0
    rgb = arr[..., :3]
    lum = 0.299 * rgb[..., 0] + 0.587 * rgb[..., 1] + 0.114 * rgb[..., 2]

    # 1. Deepen existing brown-ink rim pixels toward crisp #0d1114 and boost gold warmth slightly
    dark_rim = (alpha > 0.25) & (lum < 140.0)
    t_ink = np.clip((140.0 - lum) / 85.0, 0.0, 1.0)
    arr[dark_rim, 0] = rgb[dark_rim, 0] * (1.0 - 0.85 * t_ink[dark_rim]) + INK_RGB[0] * (0.85 * t_ink[dark_rim])
    arr[dark_rim, 1] = rgb[dark_rim, 1] * (1.0 - 0.85 * t_ink[dark_rim]) + INK_RGB[1] * (0.85 * t_ink[dark_rim])
    arr[dark_rim, 2] = rgb[dark_rim, 2] * (1.0 - 0.85 * t_ink[dark_rim]) + INK_RGB[2] * (0.85 * t_ink[dark_rim])

    # Add a subtle crisp 1px-solid #0d1114 outer contour halo on the outside edge of the lozenge
    opaque = arr[..., 3] > 180
    pad = np.pad(opaque, 1, mode="constant", constant_values=False)
    dil1 = pad[1:-1, 1:-1] | pad[:-2, 1:-1] | pad[2:, 1:-1] | pad[1:-1, :-2] | pad[1:-1, 2:]
    outer_ring = dil1 & (~opaque) & (arr[..., 3] < 220)
    arr[outer_ring, 0] = INK_RGB[0]
    arr[outer_ring, 1] = INK_RGB[1]
    arr[outer_ring, 2] = INK_RGB[2]
    arr[outer_ring, 3] = np.maximum(arr[outer_ring, 3], 235.0)

    # Smooth-cover the old pale-brass quill interior strictly inside the central parchment field
    yy, xx = np.mgrid[0:h, 0:w].astype(np.float32)
    mask_old = (
        (xx >= w * 0.37) & (xx <= w * 0.63) &
        (yy >= h * 0.17) & (yy <= h * 0.72) &
        (alpha > 0.9)
    )
    # Sample clean warm parchment gold right next to the old nib (left/right cheeks inside diamond)
    left_sample = rgb[int(h * 0.34):int(h * 0.56), int(w * 0.25):int(w * 0.35)].reshape(-1, 3)
    right_sample = rgb[int(h * 0.34):int(h * 0.56), int(w * 0.65):int(w * 0.75)].reshape(-1, 3)
    gold_fill = np.median(np.vstack([left_sample, right_sample]), axis=0)
    # Warm golden #f2bf56 blend matching the parchment highlight
    gold_rgb = 0.55 * gold_fill + 0.45 * np.array([244.0, 195.0, 92.0], dtype=np.float32)
    # Soft vertical gradient matching the diamond lighting (brighter top, warmer bottom)
    grad = np.clip((yy - h * 0.18) / (h * 0.55), 0.0, 1.0)
    patch_r = gold_rgb[0] * (1.03 - 0.07 * grad)
    patch_g = gold_rgb[1] * (1.02 - 0.09 * grad)
    patch_b = gold_rgb[2] * (1.00 - 0.12 * grad)
    # Feathered patch edge so zero seam shows on parchment
    fx = np.clip(np.minimum(xx - w * 0.37, w * 0.63 - xx) / 3.0, 0.0, 1.0)
    fy = np.clip(np.minimum(yy - h * 0.17, h * 0.72 - yy) / 3.0, 0.0, 1.0)
    fw = np.where(mask_old, fx * fy, 0.0)
    arr[..., 0] = arr[..., 0] * (1.0 - fw) + np.clip(patch_r, 0, 255) * fw
    arr[..., 1] = arr[..., 1] * (1.0 - fw) + np.clip(patch_g, 0, 255) * fw
    arr[..., 2] = arr[..., 2] * (1.0 - fw) + np.clip(patch_b, 0, 255) * fw

    base = Image.fromarray(np.clip(np.round(arr), 0, 255).astype(np.uint8), mode="RGBA")

    # 2. Composite an 8x supersampled bold #0d1114 quill-nib '!' glyph + solid dot
    ss = 8
    S = w * ss
    glyph = Image.new("RGBA", (S, S), (0, 0, 0, 0))
    gd = ImageDraw.Draw(glyph)
    cx = S * 0.5

    # Bold high-contrast quill nib silhouette (reads crisply even at 24px!)
    nib_pts = [
        (cx - 2.0 * ss, 19.0 * ss),   # top left tip
        (cx + 2.0 * ss, 19.0 * ss),   # top right tip
        (cx + 12.2 * ss, 42.5 * ss),  # right shoulder flare
        (cx + 7.2 * ss, 66.5 * ss),   # right waist taper
        (cx + 9.2 * ss, 68.5 * ss),   # right collar lip
        (cx + 8.6 * ss, 72.2 * ss),   # bottom right collar
        (cx - 8.6 * ss, 72.2 * ss),   # bottom left collar
        (cx - 9.2 * ss, 68.5 * ss),   # left collar lip
        (cx - 7.2 * ss, 66.5 * ss),   # left waist taper
        (cx - 12.2 * ss, 42.5 * ss),  # left shoulder flare
    ]
    gd.polygon(nib_pts, fill=(*INK_RGB, 255))

    # Crisp thin warm-gold nib slit + breather hole punched inside the dark ink silhouette
    gold_slit = (242, 191, 86, 255)
    gd.rectangle([cx - 1.2 * ss, 24.5 * ss, cx + 1.2 * ss, 46.5 * ss], fill=gold_slit)
    gd.ellipse([cx - 3.3 * ss, 44.5 * ss, cx + 3.3 * ss, 51.1 * ss], fill=gold_slit)
    # Subtle collar highlight bar so it unmistakably reads as a quill nib up close without hurting '!' contrast
    gd.rectangle([cx - 5.8 * ss, 67.6 * ss, cx + 5.8 * ss, 69.2 * ss], fill=(214, 162, 68, 255))

    # Bold solid dark-ink exclamation dot below the nib
    dy = 83.2 * ss
    dr = 7.8 * ss
    gd.ellipse([cx - dr, dy - dr, cx + dr, dy + dr], fill=(*INK_RGB, 255))
    # Tiny subtle warm-gold specular fleck (kept very small so dot stays punchy dark!)
    gd.ellipse([cx - 3.6 * ss, dy - 4.0 * ss, cx - 1.2 * ss, dy - 1.6 * ss], fill=(242, 191, 86, 175))

    base.alpha_composite(glyph.resize((w, h), Image.Resampling.LANCZOS))
    return base


def build_bd_markers(raw_dir: Path, qa_dir: Path | None) -> dict[str, Any]:
    """Build Contract 5: public/biomes/crozon_coast/bd_markers_sheet.webp (512x256 RGBA <= 45 KiB)."""
    sheet = Image.new("RGBA", (MARKER_CELL * 4, MARKER_CELL * 2), (0, 0, 0, 0))

    roast_cut = clean_raw_cutout(find_raw_file(raw_dir, "marker_npc_roast"), preserve_glow="amber", min_pocket_px=12)
    done_cut = clean_raw_cutout(find_raw_file(raw_dir, "marker_npc_done"), preserve_glow="none", min_pocket_px=12)
    herb_cut = clean_raw_cutout(find_raw_file(raw_dir, "marker_forage_herb"), preserve_glow="none", min_pocket_px=8)
    buoy_cut = clean_raw_cutout(find_raw_file(raw_dir, "marker_exit_buoy"), preserve_glow="amber", min_pocket_px=10)

    cells = [
        (0, 0, enhance_npc_roast_marker(place_marker_in_cell(roast_cut, pad=6))),
        (1, 0, place_marker_in_cell(done_cut, pad=7)),
        (2, 0, render_ground_rune_cyan(MARKER_CELL)),
        (3, 0, render_ground_rune_boss(MARKER_CELL)),
        (0, 1, place_marker_in_cell(herb_cut, pad=6)),
        (1, 1, render_interact_chevron(MARKER_CELL)),
        (2, 1, place_marker_in_cell(buoy_cut, pad=5)),
        (3, 1, render_contact_ao_radial(MARKER_CELL)),
    ]
    for c, r, im in cells:
        sheet.paste(im, (c * MARKER_CELL, r * MARKER_CELL))

    # Strict border zero-alpha check for contact_ao_radial cell (3,1)
    ao_a = np.array(cells[7][2], dtype=np.uint8)[..., 3]
    border_max = int(max(ao_a[0, :].max(), ao_a[-1, :].max(), ao_a[:, 0].max(), ao_a[:, -1].max()))
    assert border_max == 0, f"contact_ao_radial border alpha must be 0, got {border_max}"

    out_path = PUBLIC_DIR / "biomes" / "crozon_coast" / "bd_markers_sheet.webp"
    out_path.parent.mkdir(parents=True, exist_ok=True)
    sz_bytes, used_q = save_webp_under_budget(
        sheet,
        out_path,
        MARKER_MAX_BYTES,
        qualities=((90, 92), (86, 90), (82, 88), (78, 86), (74, 84), (70, 80)),
    )
    assert sz_bytes <= MARKER_MAX_BYTES, f"bd_markers_sheet.webp exceeds 45 KiB ({sz_bytes} bytes)"

    if qa_dir is not None:
        # Render dark-teal checkerboard QA sheet at 2x scale for crystal-clear inspection
        qa_sheet = sheet.resize((MARKER_CELL * 8, MARKER_CELL * 4), Image.Resampling.NEAREST)
        sw, sh = qa_sheet.size
        tile = 16
        yy, xx = np.mgrid[0:sh, 0:sw]
        checker = ((xx // tile) + (yy // tile)) % 2
        bg = np.where(
            checker[..., None] == 0,
            np.array([32, 46, 54], dtype=np.uint8),
            np.array([48, 66, 76], dtype=np.uint8),
        )
        bg_im = Image.fromarray(bg, mode="RGB").convert("RGBA")
        bg_im.alpha_composite(qa_sheet)
        d = ImageDraw.Draw(bg_im)
        for c in range(1, 4):
            d.line([(c * 256, 0), (c * 256, sh)], fill=(255, 80, 80, 170), width=1)
        d.line([(0, 256), (sw, 256)], fill=(255, 80, 80, 170), width=1)
        # Draw white-ish card backing behind contact_ao_radial preview? No, also save a light-bg preview for AO!
        bg_im.convert("RGB").save(qa_dir / "bd_markers_qa_dark.png")
        light = np.where(
            checker[..., None] == 0,
            np.array([150, 165, 160], dtype=np.uint8),
            np.array([175, 190, 185], dtype=np.uint8),
        )
        lm = Image.fromarray(light, mode="RGB").convert("RGBA")
        lm.alpha_composite(qa_sheet)
        ld = ImageDraw.Draw(lm)
        for c in range(1, 4):
            ld.line([(c * 256, 0), (c * 256, sh)], fill=(220, 60, 60, 170), width=1)
        ld.line([(0, 256), (sw, 256)], fill=(220, 60, 60, 170), width=1)
        lm.convert("RGB").save(qa_dir / "bd_markers_qa_light.png")

    print(
        f"  markers/bd_markers : 512x256  {sz_bytes / 1024:6.1f} KiB (q={used_q}, ao_border_max={border_max})"
    )
    return {"bytes": sz_bytes, "kib": round(sz_bytes / 1024, 1), "quality": used_q, "ao_border_max": border_max}


HERO_SPECS: list[dict[str, Any]] = [
    {
        "id": "garde-menhir",
        "preserve_glow": "cyan",
        "min_pocket_px": 16,
        # walkSequence: [1, 2, 3, 2] -> L -> PASS -> R -> PASS
        "cells": [
            # r0 side
            [("head", (0, 0)), ("gen", "garde_r0c1_lantern"), ("head", (0, 2)), ("gen", "garde_r0c3_opp")],
            # r1 front (c1=L-up, c2=neutral pass, c3=R-up from old r1c2)
            [("head", (1, 0)), ("head", (1, 1)), ("gen", "garde_r1c2_pass"), ("head", (1, 2))],
            # r2 back (all 4 with hand-inked baldric leather harness strap! c2=neutral pass!)
            [("gen", "garde_r2c0_strap"), ("gen", "garde_r2c1_strap"), ("gen", "garde_r2c2_pass_strap"), ("gen", "garde_r2c3_strap")],
        ],
    },
    {
        "id": "passeur-ecume",
        "preserve_glow": "cyan",  # Preserves cool blue-silver cutlass blade highlight intact!
        "min_pocket_px": 14,
        "cells": [
            # r0 side
            [("gen", "passeur_r0c0_solid"), ("gen", "passeur_r0c1_solid"), ("gen", "passeur_r0c2_solid"), ("gen", "passeur_r0c3_opp")],
            # r1 front (c1=R-up, c2=neutral pass, c3=L-up)
            [("gen", "passeur_r1c0_solid"), ("gen", "passeur_r1c1_solid"), ("gen", "passeur_r1c2_neutral"), ("gen", "passeur_r1c3_solid")],
            # r2 back (c1=L sole up, c2=neutral pass, c3=R sole up)
            [("gen", "passeur_r2c0_solid"), ("gen", "passeur_r2c1_left"), ("gen", "passeur_r2c2_pass"), ("gen", "passeur_r2c3_solid")],
        ],
    },
    {
        "id": "barde-tisseur",
        "preserve_glow": "cyan",
        "min_pocket_px": 8,  # Clear harp string white gaps
        "cells": [
            # r0 side
            [("head", (0, 0)), ("head", (0, 1)), ("head", (0, 2)), ("gen", "barde_r0c3_opp")],
            # r1 front (c1=R-up, c2=neutral pass, c3=L-up from old r1c2)
            [("head", (1, 0)), ("head", (1, 1)), ("gen", "barde_r1c2_neutral"), ("head", (1, 2))],
            # r2 back (c1=R sole up sheath right, c2=neutral pass sheath right, c3=L sole up FIXED sheath right!)
            [("head", (2, 0)), ("head", (2, 1)), ("gen", "barde_r2c2_pass"), ("gen", "barde_r2c3_left_fix")],
        ],
    },
    {
        "id": "ombrier-yeun",
        "preserve_glow": "cyan",
        "min_pocket_px": 14,
        "cells": [
            # r0 side
            [("head", (0, 0)), ("head", (0, 1)), ("head", (0, 2)), ("gen", "ombrier_r0c3_opp")],
            # r1 front (c1=R-up FIXED sickle outside, c2=neutral pass, c3=L-up from old r1c2)
            [("head", (1, 0)), ("gen", "ombrier_r1c1_fix"), ("gen", "ombrier_r1c2_neutral"), ("head", (1, 2))],
            # r2 back (c1=L sole up, c2=neutral pass, c3=R sole up from old r2c2 with lantern left + sickle right + clasp right!)
            [("head", (2, 0)), ("head", (2, 1)), ("gen", "ombrier_r2c2_pass"), ("head", (2, 2))],
        ],
    },
]


def main() -> None:
    parser = argparse.ArgumentParser(description="Pass 2 BD sprite, boat rig parts, and marker builder")
    parser.add_argument("--raw-dir", type=Path, default=DEFAULT_RAW_DIR)
    parser.add_argument("--qa-dir", type=Path, default=None)
    args = parser.parse_args()

    if args.qa_dir is not None:
        args.qa_dir.mkdir(parents=True, exist_ok=True)

    print("=== 1. Repairing 4 Hero Overworld Sheets (1024x768 RGBA <= 140 KiB) ===")
    hero_reports = [build_hero_overworld(spec, args.raw_dir, args.qa_dir) for spec in HERO_SPECS]

    print("\n=== 2. Building Inhabited Rigged Boat Parts (1024x512 RGBA <= 110 KiB) ===")
    parts_report = build_boat_parts(args.raw_dir, args.qa_dir)

    print("\n=== 3. Recentering Fallback Boat Sheet (1024x512 RGBA <= 110 KiB) ===")
    boat_report = build_recentered_boat_sheet(args.qa_dir)

    print("\n=== 4. Building BD Markers Sheet (512x256 RGBA <= 45 KiB) ===")
    markers_report = build_bd_markers(args.raw_dir, args.qa_dir)

    if args.qa_dir is not None:
        summary = {
            "heroes": hero_reports,
            "boat_parts": parts_report,
            "boat_sheet": boat_report,
            "markers": markers_report,
        }
        (args.qa_dir / "pass2_report.json").write_text(json.dumps(summary, indent=2) + "\n", encoding="utf-8")

    print("\nAll Pass 2 sprites, boat parts, and BD markers exported cleanly!")


if __name__ == "__main__":
    main()
