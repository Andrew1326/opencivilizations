"""
Library — 3x3 stone hall of learning (medieval look).

Buttressed stone hall with tall arched windows, a columned porch with a
pediment carrying an open-book emblem, and a small domed drum with a lantern
on the roof. Two open-book lecterns flank the entrance.
"""

import math

import sys
import os
sys.path.insert(0, os.path.join(os.path.dirname(__file__), '..'))

from lib.geometry import bmesh_box, bmesh_prism, bmesh_cone
from lib.materials import mat_pbr
from lib.parts import box, cyl, hip_roof, gable_roof, dome, arch_panel, pydata, mat_plain


def _open_book(name, x, y, z, page, cover, scale=1.0, axis='x'):
    """Open book lying face up; spine along `axis`."""
    w, d = 0.30 * scale, 0.22 * scale
    for s in (-1, 1):
        if axis == 'x':
            box(f"{name}_Cover{s}", (w + 0.03, d + 0.02, 0.025 * scale), (x, y + s * d / 2, z + 0.03 * scale), cover, rot=(s * 14, 0, 0))
            box(f"{name}_Page{s}", (w, d, 0.04 * scale), (x, y + s * d / 2, z + 0.055 * scale), page, rot=(s * 14, 0, 0))
        else:
            box(f"{name}_Cover{s}", (d + 0.02, w + 0.03, 0.025 * scale), (x + s * d / 2, y, z + 0.03 * scale), cover, rot=(0, -s * 14, 0))
            box(f"{name}_Page{s}", (d, w, 0.04 * scale), (x + s * d / 2, y, z + 0.055 * scale), page, rot=(0, -s * 14, 0))


def build_library(materials, age='medieval'):
    m = materials
    Z = 0.0
    page = mat_plain("BookPage", (0.92, 0.88, 0.76), roughness=0.7)
    cover = mat_pbr("BookCover", (0.42, 0.07, 0.05), roughness=0.6)
    copper = mat_pbr("DomeCopper", (0.20, 0.42, 0.36), roughness=0.55, metallic=0.2)

    bmesh_box("Ground", (5.5, 5.5, 0.06), (0, 0, Z + 0.03), m['ground'])
    bmesh_box("Base1", (4.95, 4.60, 0.12), (0.05, 0, Z + 0.06), m['stone_dark'], bevel=0.03)
    bmesh_box("Base2", (4.60, 4.25, 0.12), (-0.05, 0, Z + 0.18), m['stone_dark'], bevel=0.03)
    BZ = Z + 0.24

    # --- Main hall ---
    x0, x1, hy, H = -2.25, 0.95, 1.95, 2.5
    cx, w = (x0 + x1) / 2, x1 - x0
    bmesh_box("Hall", (w, 2 * hy, H), (cx, 0, BZ + H / 2), m['stone'], bevel=0.02)
    bmesh_box("Plinth", (w + 0.10, 2 * hy + 0.10, 0.30), (cx, 0, BZ + 0.15), m['stone_dark'], bevel=0.02)
    bmesh_box("Cornice", (w + 0.14, 2 * hy + 0.14, 0.14), (cx, 0, BZ + H - 0.07), m['stone_light'], bevel=0.02)

    # Tall arched windows + buttresses on the visible long side
    win_x = [x0 + 0.48 + i * 0.75 for i in range(4)]
    for i, x in enumerate(win_x):
        arch_panel(f"WinSurR_{i}", 0.50, 1.52, (x, -hy - 0.01, BZ + 0.56), m['stone_light'], facing='y', depth=0.06)
        arch_panel(f"WinR_{i}", 0.36, 1.38, (x, -hy - 0.03, BZ + 0.63), m['window'], facing='y', depth=0.06)
        bmesh_box(f"MullR_{i}", (0.035, 0.03, 1.2), (x, -hy - 0.065, BZ + 1.23), m['stone_light'])
    for i in range(5):
        x = x0 + 0.10 + i * 0.75
        bmesh_box(f"Buttress_{i}", (0.18, 0.16, H - 0.25), (x, -hy - 0.07, BZ + (H - 0.25) / 2), m['stone_upper'], bevel=0.02)
        box(f"ButtressCap_{i}", (0.18, 0.20, 0.10), (x, -hy - 0.05, BZ + H - 0.22), m['stone_light'], rot=(-35, 0, 0))
    # Windows on the front, either side of the porch
    for s in (-1, 1):
        arch_panel(f"WinSurF_{s}", 0.42, 1.52, (x1 + 0.01, s * 1.58, BZ + 0.56), m['stone_light'], facing='x', depth=0.06)
        arch_panel(f"WinF_{s}", 0.28, 1.38, (x1 + 0.03, s * 1.58, BZ + 0.63), m['window'], facing='x', depth=0.06)

    # --- Roof, drum, dome, lantern ---
    RZ = BZ + H
    hip_roof("Roof", w, 2 * hy, 1.15, (cx, 0, RZ), m['roof'], overhang=0.20)
    DZ = RZ + 0.55
    bmesh_prism("Drum", 0.80, 1.05, 8, (cx, 0, DZ), m['stone_upper'])
    bmesh_prism("DrumRing", 0.86, 0.10, 8, (cx, 0, DZ + 0.95), m['stone_light'])
    for i in range(8):     # little lights around the drum
        a = 2 * math.pi * (i + 0.5) / 8
        box(f"DrumWin_{i}", (0.05, 0.20, 0.34), (cx + 0.745 * math.cos(a), 0.745 * math.sin(a), DZ + 0.70), m['window'],
            rot=(0, 0, math.degrees(a)))
    dome("Dome", 0.78, (cx, 0, DZ + 1.05), copper, segs=16, rings=6, zscale=0.92)
    cyl("Lantern", 0.15, 0.26, (cx, 0, DZ + 1.05 + 0.68), m['stone_light'], segs=8)
    bmesh_cone("LanternCap", 0.20, 0.26, 8, (cx, 0, DZ + 1.05 + 0.94), copper, smooth=False)
    cyl("Finial", 0.02, 0.22, (cx, 0, DZ + 2.25), m['gold'], segs=6)
    dome("FinialBall", 0.06, (cx, 0, DZ + 2.42), m['gold'], segs=8, rings=3)

    # --- Columned porch with pediment ---
    px0, px1, phy = x1, 2.15, 1.25
    pcx, pw = (px0 + px1) / 2, px1 - px0
    bmesh_box("PorchFloor", (pw + 0.1, 2 * phy + 0.2, 0.10), (pcx + 0.02, 0, BZ + 0.05), m['stone_light'], bevel=0.02)
    for i in range(3):
        bmesh_box(f"Step_{i}", (0.16, 1.7, 0.08), (px1 + 0.15 + i * 0.14, 0, BZ - 0.02 - i * 0.08), m['stone_light'])
    col_h = 1.78
    for i, y in enumerate((-1.08, -0.37, 0.37, 1.08)):
        bmesh_box(f"ColBase_{i}", (0.34, 0.34, 0.10), (px1 - 0.20, y, BZ + 0.15), m['stone_light'])
        cyl(f"Col_{i}", 0.13, col_h, (px1 - 0.20, y, BZ + 0.20), m['stone_light'], segs=12, r_top=0.11)
        bmesh_box(f"ColCap_{i}", (0.34, 0.34, 0.10), (px1 - 0.20, y, BZ + 0.20 + col_h + 0.05), m['stone_light'])
    EZ = BZ + 0.20 + col_h + 0.10
    bmesh_box("Entablature", (pw + 0.04, 2 * phy + 0.12, 0.22), (pcx, 0, EZ + 0.11), m['stone_light'], bevel=0.02)
    gable_roof("PorchRoof", pw + 0.04, 2 * phy + 0.12, 0.62, (pcx, 0, EZ + 0.22), m['roof'], ridge='x', overhang=0.10, gable_overhang=0.04)
    fx = px1 + 0.07
    pydata("Pediment", [(fx, -phy + 0.08, EZ + 0.24), (fx, phy - 0.08, EZ + 0.24), (fx, 0, EZ + 0.76)], [(0, 1, 2)], m['stone_light'])
    for s in (-1, 1):   # open-book emblem on the pediment
        box(f"Emblem_{s}", (0.03, 0.22, 0.17), (fx + 0.02, s * 0.115, EZ + 0.42), m['gold'], rot=(s * -12, 0, 0))

    # Door
    arch_panel("DoorSurround", 0.92, 1.62, (x1 + 0.01, 0, BZ + 0.10), m['stone_light'], facing='x', depth=0.06)
    arch_panel("Door", 0.70, 1.48, (x1 + 0.03, 0, BZ + 0.10), m['door'], facing='x', depth=0.06)
    bmesh_box("DoorSplit", (0.03, 0.03, 1.2), (x1 + 0.065, 0, BZ + 0.70), m['wood_dark'])

    # --- Lecterns with open books either side of the steps ---
    for s in (-1, 1):
        lx, ly = px1 - 0.05, s * 1.62
        bmesh_box(f"LecternBase_{s}", (0.46, 0.46, 0.10), (lx, ly, BZ + 0.05), m['stone_dark'], bevel=0.02)
        bmesh_box(f"Lectern_{s}", (0.34, 0.34, 0.46), (lx, ly, BZ + 0.33), m['stone'], bevel=0.02)
        bmesh_box(f"LecternTop_{s}", (0.44, 0.50, 0.06), (lx, ly, BZ + 0.59), m['stone_light'], bevel=0.01)
        _open_book(f"Book_{s}", lx, ly, BZ + 0.62, page, cover, scale=1.25, axis='x')
