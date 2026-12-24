"""
University — 3x3 formal college (enlightenment look).

Symmetrical pale-stone range with two short wings, a pedimented centre
pavilion carrying a clock tower with a copper cupola, slate hipped roofs, and
a walled forecourt with lawns and a fountain.
"""

import math

import sys
import os
sys.path.insert(0, os.path.join(os.path.dirname(__file__), '..'))

from lib.geometry import bmesh_box, bmesh_prism, bmesh_cone
from lib.materials import mat_pbr, mat_roof_tiles
from lib.parts import box, cyl, bar, hip_roof, gable_roof, dome, arch_panel, pydata, blob, mat_plain


def _window(name, x, y, z, facing, m, w=0.24, h=0.44):
    """Sash window with a pale surround and sill; (x, y) on the wall face, z = sill height."""
    if facing == 'x':
        bmesh_box(f"{name}_Sur", (0.04, w + 0.10, h + 0.10), (x + 0.01, y, z + h / 2), m['plaster'])
        bmesh_box(f"{name}_Glass", (0.04, w, h), (x + 0.025, y, z + h / 2), m['window'])
        bmesh_box(f"{name}_Bar", (0.02, w, 0.025), (x + 0.045, y, z + h / 2), m['plaster'])
        bmesh_box(f"{name}_Sill", (0.08, w + 0.16, 0.04), (x + 0.03, y, z - 0.06), m['plaster'])
    else:
        bmesh_box(f"{name}_Sur", (w + 0.10, 0.04, h + 0.10), (x, y - 0.01, z + h / 2), m['plaster'])
        bmesh_box(f"{name}_Glass", (w, 0.04, h), (x, y - 0.025, z + h / 2), m['window'])
        bmesh_box(f"{name}_Bar", (w, 0.02, 0.025), (x, y - 0.045, z + h / 2), m['plaster'])
        bmesh_box(f"{name}_Sill", (w + 0.16, 0.08, 0.04), (x, y - 0.03, z - 0.06), m['plaster'])


def build_university(materials, age='enlightenment'):
    m = materials
    Z = 0.0
    slate = mat_roof_tiles("Slate", (0.24, 0.27, 0.34))
    copper = mat_pbr("CupolaCopper", (0.20, 0.44, 0.38), roughness=0.5, metallic=0.2)
    lawn = mat_pbr("Lawn", (0.20, 0.42, 0.10), roughness=0.95)
    hedge = mat_pbr("Topiary", (0.08, 0.26, 0.07), roughness=0.9)
    white = mat_plain("ClockFace", (0.95, 0.93, 0.86), roughness=0.5)
    water = mat_plain("FountainWater", (0.10, 0.30, 0.42), roughness=0.08)
    wall = m['stone_light']

    bmesh_box("Ground", (5.5, 5.5, 0.06), (0, 0, Z + 0.03), m['ground'])
    bmesh_box("Terrace", (4.95, 4.90, 0.12), (0, 0, Z + 0.06), m['stone_dark'], bevel=0.03)
    BZ = Z + 0.12

    H = 1.90
    FLOORS = (0.42, 1.20)          # sill heights of the two storeys

    # --- Main range along the back ---
    mx0, mx1, hy = -2.32, -0.72, 2.30
    mcx = (mx0 + mx1) / 2
    bmesh_box("Range", (mx1 - mx0, 2 * hy, H), (mcx, 0, BZ + H / 2), wall, bevel=0.02)
    hip_roof("RangeRoof", mx1 - mx0, 2 * hy, 0.85, (mcx, 0, BZ + H), slate, overhang=0.10)

    # --- Two short wings ---
    wx1, ww = 1.00, 0.88
    for s in (-1, 1):
        wy = s * (hy - ww / 2)
        bmesh_box(f"Wing_{s}", (wx1 - mx1, ww, H), ((wx1 + mx1) / 2, wy, BZ + H / 2), wall, bevel=0.02)
        hip_roof(f"WingRoof_{s}", wx1 - mcx, ww, 0.62, ((wx1 + mcx) / 2, wy, BZ + H), slate, overhang=0.10)
        bmesh_box(f"WingCornice_{s}", (wx1 - mx1, ww + 0.10, 0.09), ((wx1 + mx1) / 2 + 0.05, wy, BZ + H - 0.045), m['plaster'])
        bmesh_box(f"WingCourse_{s}", (wx1 - mx1, ww + 0.06, 0.05), ((wx1 + mx1) / 2 + 0.03, wy, BZ + 1.02), m['plaster'])
        for i, z in enumerate(FLOORS):          # wing end windows
            _window(f"WinEnd_{s}_{i}", wx1, wy, BZ + z, 'x', m)
    bmesh_box("RangeCornice", (mx1 - mx0 + 0.10, 2 * hy + 0.10, 0.09), (mcx, 0, BZ + H - 0.045), m['plaster'])
    bmesh_box("RangeCourse", (mx1 - mx0 + 0.06, 2 * hy + 0.06, 0.05), (mcx, 0, BZ + 1.02), m['plaster'])
    bmesh_box("Plinth", (mx1 - mx0 + 0.08, 2 * hy + 0.08, 0.22), (mcx, 0, BZ + 0.11), m['stone_dark'])

    # Windows: long outer side, courtyard face of the far wing, front of the range
    for i, z in enumerate(FLOORS):
        for j in range(6):
            _window(f"WinSide_{i}_{j}", mx0 + 0.32 + j * 0.54, -hy, BZ + z, 'y', m)
        for j in range(3):
            _window(f"WinCourt_{i}_{j}", mx1 + 0.32 + j * 0.52, hy - ww, BZ + z, 'y', m)
        for s in (-1, 1):
            _window(f"WinFront_{i}_{s}", mx1, s * 1.10, BZ + z, 'x', m)

    # --- Centre pavilion with pediment ---
    px1, phy, PH = -0.36, 0.78, 2.45
    pcx = (mx0 + px1) / 2
    bmesh_box("Pavilion", (px1 - mx0, 2 * phy, PH), (pcx, 0, BZ + PH / 2), wall, bevel=0.02)
    bmesh_box("PavCornice", (px1 - mx0 + 0.10, 2 * phy + 0.10, 0.10), (pcx, 0, BZ + PH - 0.05), m['plaster'])
    gable_roof("PavRoof", px1 - mx0, 2 * phy, 0.58, (pcx, 0, BZ + PH), slate, ridge='x', overhang=0.10, gable_overhang=0.06)
    fx = px1 + 0.07
    pydata("Pediment", [(fx, -phy - 0.02, BZ + PH + 0.02), (fx, phy + 0.02, BZ + PH + 0.02), (fx, 0, BZ + PH + 0.50)], [(0, 1, 2)], m['plaster'])
    cyl("PedimentOculus", 0.11, 0.03, (fx, 0, BZ + PH + 0.19), m['window'], segs=12, axis='x')
    for i, y in enumerate((-0.66, -0.26, 0.26, 0.66)):      # giant pilasters
        bmesh_box(f"Pilaster_{i}", (0.07, 0.13, PH - 0.30), (px1 + 0.03, y, BZ + 0.20 + (PH - 0.30) / 2), m['plaster'])
    arch_panel("DoorSurround", 0.44, 0.92, (px1 + 0.02, 0, BZ + 0.02), m['plaster'], facing='x', depth=0.05)
    arch_panel("Door", 0.32, 0.84, (px1 + 0.04, 0, BZ + 0.02), m['door'], facing='x', depth=0.05)
    _window("WinPavTop", px1, 0, BZ + 1.42, 'x', m, w=0.28, h=0.58)
    for s in (-1, 1):
        _window(f"WinPav_{s}_0", px1, s * 0.46, BZ + FLOORS[0], 'x', m, w=0.18)
        _window(f"WinPav_{s}_1", px1, s * 0.46, BZ + 1.42, 'x', m, w=0.18, h=0.58)
    for i in range(3):
        bmesh_box(f"Step_{i}", (0.13, 0.95 + i * 0.16, 0.05), (px1 + 0.08 + i * 0.12, 0, BZ + 0.13 - i * 0.05), m['plaster'])

    # --- Clock tower over the pavilion ---
    tx, th = -1.38, 0.52
    TZ = BZ + PH
    TH = 2.05
    bmesh_box("Tower", (2 * th, 2 * th, TH), (tx, 0, TZ + TH / 2), wall, bevel=0.02)
    bmesh_box("TowerBand", (2 * th + 0.08, 2 * th + 0.08, 0.07), (tx, 0, TZ + 0.95), m['plaster'])
    bmesh_box("TowerCornice", (2 * th + 0.16, 2 * th + 0.16, 0.11), (tx, 0, TZ + TH), m['plaster'], bevel=0.02)
    cz = TZ + 1.48
    cyl("ClockRimX", 0.36, 0.03, (tx + th, 0, cz), m['gold'], segs=20, axis='x')
    cyl("ClockX", 0.31, 0.05, (tx + th, 0, cz), white, segs=20, axis='x')
    bar("HandX1", (tx + th + 0.06, 0, cz), (tx + th + 0.06, 0.0, cz + 0.24), 0.035, m['iron'])
    bar("HandX2", (tx + th + 0.06, 0, cz), (tx + th + 0.06, 0.16, cz - 0.06), 0.035, m['iron'])
    cyl("ClockRimY", 0.36, 0.03, (tx, -th - 0.03, cz), m['gold'], segs=20, axis='y')
    cyl("ClockY", 0.31, 0.05, (tx, -th - 0.05, cz), white, segs=20, axis='y')
    bar("HandY1", (tx, -th - 0.06, cz), (tx, -th - 0.06, cz + 0.24), 0.035, m['iron'])
    bar("HandY2", (tx, -th - 0.06, cz), (tx + 0.16, -th - 0.06, cz - 0.06), 0.035, m['iron'])
    arch_panel("LouvreX", 0.26, 0.50, (tx + th + 0.01, 0, TZ + 0.30), m['window'], facing='x', depth=0.04)
    arch_panel("LouvreY", 0.26, 0.50, (tx, -th - 0.01, TZ + 0.30), m['window'], facing='y', depth=0.04)

    CZ = TZ + TH + 0.055
    bmesh_prism("CupolaDrum", 0.40, 0.46, 8, (tx, 0, CZ), m['plaster'])
    for i in range(8):
        a = 2 * math.pi * (i + 0.5) / 8
        box(f"CupolaArch_{i}", (0.04, 0.15, 0.28), (tx + 0.365 * math.cos(a), 0.365 * math.sin(a), CZ + 0.22), m['window'],
            rot=(0, 0, math.degrees(a)))
    bmesh_prism("CupolaRing", 0.46, 0.06, 8, (tx, 0, CZ + 0.46), m['plaster'])
    dome("CupolaDome", 0.42, (tx, 0, CZ + 0.52), copper, segs=16, rings=5, zscale=1.05)
    cyl("Spire", 0.022, 0.50, (tx, 0, CZ + 0.94), m['gold'], segs=6)
    dome("SpireBall", 0.06, (tx, 0, CZ + 1.12), m['gold'], segs=8, rings=3)

    # Chimneys on the range roof
    for i, y in enumerate((-1.75, -1.05, 1.05, 1.75)):
        bmesh_box(f"Chimney_{i}", (0.16, 0.26, 0.55), (mcx - 0.1, y, BZ + H + 0.62), wall)
        bmesh_box(f"ChimneyCap_{i}", (0.20, 0.30, 0.05), (mcx - 0.1, y, BZ + H + 0.91), m['stone_dark'])

    # --- Forecourt: lawns, cross paths, fountain, low wall with gate piers ---
    cx0, cx1, chy = px1 + 0.42, 2.12, hy - ww - 0.16
    ccx = (cx0 + cx1) / 2
    path = 0.26
    for sx in (-1, 1):
        for sy in (-1, 1):
            lw, ld = (cx1 - cx0 - path) / 2, (2 * chy - path) / 2
            lx, ly = ccx + sx * (path / 2 + lw / 2), sy * (path / 2 + ld / 2)
            bmesh_box(f"Lawn_{sx}_{sy}", (lw, ld, 0.05), (lx, ly, BZ + 0.025), lawn, bevel=0.015)
            bmesh_cone(f"Topiary_{sx}_{sy}", 0.13, 0.40, 8, (lx, ly, BZ + 0.05), hedge, smooth=False)
    cyl("FountainBasin", 0.30, 0.13, (ccx, 0, BZ), m['plaster'], segs=14)
    cyl("FountainWater", 0.25, 0.02, (ccx, 0, BZ + 0.125), water, segs=14)
    cyl("FountainStem", 0.045, 0.34, (ccx, 0, BZ + 0.13), m['plaster'], segs=8)
    cyl("FountainBowl", 0.05, 0.07, (ccx, 0, BZ + 0.44), m['plaster'], segs=10, r_top=0.14)

    wxf = 2.36
    for s in (-1, 1):
        bmesh_box(f"CourtWallSide_{s}", (wxf - wx1, 0.10, 0.30), ((wxf + wx1) / 2, s * (hy - 0.05), BZ + 0.15), wall)
        bmesh_box(f"CourtWallFront_{s}", (0.10, hy - 0.40, 0.30), (wxf - 0.05, s * (0.40 + (hy - 0.40) / 2), BZ + 0.15), wall)
        for k, (pxx, pyy) in enumerate(((wxf - 0.05, s * 0.40), (wxf - 0.05, s * (hy - 0.05)))):
            bmesh_box(f"Pier_{s}_{k}", (0.18, 0.18, 0.50), (pxx, pyy, BZ + 0.25), m['plaster'], bevel=0.01)
            dome(f"PierBall_{s}_{k}", 0.07, (pxx, pyy, BZ + 0.52), m['plaster'], segs=8, rings=3, zscale=1.6)
