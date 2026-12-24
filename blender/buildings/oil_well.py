"""
Oil Well — 2x2 drilling site (industrial look).

Steel lattice derrick over a timber drill floor at the back, a beam pump
nodding in front of it, a riveted storage tank fed by ground pipes, and a few
oil drums on a gravel pad.
"""

import math

import sys
import os
sys.path.insert(0, os.path.join(os.path.dirname(__file__), '..'))

from lib.geometry import bmesh_box, bmesh_cone
from lib.materials import mat_pbr
from lib.parts import box, cyl, bar, beam, mat_plain


def _derrick(name, cx, cy, z, half_base, half_top, height, levels, steel):
    """Four-legged tapering lattice tower with girts and X bracing on every face."""
    def ring(t):
        h = half_base + (half_top - half_base) * t
        zz = z + height * t
        return [(cx - h, cy - h, zz), (cx + h, cy - h, zz), (cx + h, cy + h, zz), (cx - h, cy + h, zz)]

    rings = [ring(i / levels) for i in range(levels + 1)]
    for k in range(4):
        bar(f"{name}_Leg{k}", rings[0][k], rings[-1][k], 0.075, steel)
    for i in range(levels):
        lo, hi = rings[i], rings[i + 1]
        for k in range(4):
            j = (k + 1) % 4
            bar(f"{name}_Girt{i}_{k}", hi[k], hi[j], 0.045, steel)
            if i < levels - 1 or True:
                bar(f"{name}_X{i}_{k}a", lo[k], hi[j], 0.035, steel)
                bar(f"{name}_X{i}_{k}b", lo[j], hi[k], 0.035, steel)


def build_oil_well(materials, age='industrial'):
    m = materials
    Z = 0.0
    steel = mat_pbr("DerrickSteel", (0.36, 0.38, 0.42), roughness=0.5, metallic=0.3)
    red = mat_pbr("PumpRed", (0.55, 0.10, 0.05), roughness=0.5, metallic=0.1)
    tank = mat_pbr("TankPaint", (0.62, 0.60, 0.54), roughness=0.55, metallic=0.2)
    black = mat_plain("Oil", (0.012, 0.012, 0.015), roughness=0.12)
    drum = mat_pbr("DrumPaint", (0.05, 0.07, 0.10), roughness=0.45, metallic=0.3)
    yellow = mat_pbr("BlockYellow", (0.80, 0.58, 0.08), roughness=0.5)
    pipe = mat_pbr("PipeRust", (0.42, 0.24, 0.14), roughness=0.6, metallic=0.3)

    bmesh_box("Ground", (3.5, 3.5, 0.06), (0, 0, Z + 0.03), m['ground'])
    bmesh_box("Pad", (3.10, 3.10, 0.10), (0, 0, Z + 0.05), m['stone_dark'], bevel=0.03)
    BZ = Z + 0.10

    # --- Derrick on a timber drill floor ---
    dx, dy = -0.72, 0.72
    FZ = BZ + 0.26
    for sx in (-1, 1):
        for sy in (-1, 1):
            bmesh_box(f"FloorPier_{sx}_{sy}", (0.16, 0.16, 0.20), (dx + sx * 0.58, dy + sy * 0.58, BZ + 0.10), m['stone'])
    bmesh_box("DrillFloor", (1.42, 1.42, 0.08), (dx, dy, FZ - 0.02), m['wood'])
    for i in range(2):
        bmesh_box(f"FloorStep_{i}", (0.16, 0.50, 0.08), (dx + 0.79 + i * 0.15, dy - 0.25, BZ + 0.16 - i * 0.09), m['wood_dark'])
    DH = 4.15
    _derrick("Derrick", dx, dy, FZ, 0.62, 0.15, DH, 6, steel)
    TZ = FZ + DH
    bmesh_box("CrownDeck", (0.46, 0.46, 0.06), (dx, dy, TZ + 0.03), steel)
    cyl("CrownSheave", 0.13, 0.08, (dx - 0.04, dy, TZ + 0.19), m['iron'], segs=12, axis='x')
    for s in (-1, 1):
        bar(f"CrownPost_{s}", (dx, dy + s * 0.17, TZ + 0.06), (dx, dy, TZ + 0.36), 0.04, steel)
    cyl("CrownMast", 0.018, 0.40, (dx, dy, TZ + 0.34), steel, segs=6)
    box("CrownLamp", (0.07, 0.07, 0.07), (dx, dy, TZ + 0.76), mat_plain("Beacon", (0.9, 0.1, 0.05), emission=3.0))
    # monkey board part-way up
    bmesh_box("MonkeyBoard", (0.82, 0.30, 0.04), (dx + 0.12, dy - 0.42, FZ + DH * 0.52), m['wood_dark'])
    # drill string: line, travelling block, pipe into the wellhead
    cyl("DrillLine", 0.012, DH * 0.42, (dx, dy, FZ + DH * 0.58), m['iron'], segs=5)
    bmesh_box("TravBlock", (0.16, 0.10, 0.26), (dx, dy, FZ + DH * 0.52), yellow, bevel=0.02)
    cyl("DrillPipe", 0.035, DH * 0.46, (dx, dy, FZ), m['iron'], segs=6)
    cyl("Wellhead", 0.11, 0.22, (dx, dy, FZ), red, segs=10)
    cyl("RotaryTable", 0.26, 0.05, (dx, dy, FZ + 0.02), m['iron'], segs=12)

    # --- Beam pump, seen side-on along the near edge ---
    py = -0.98
    bmesh_box("PumpSkid", (1.90, 0.40, 0.08), (-0.30, py, BZ + 0.04), m['iron'])
    px = -0.28                                   # samson post
    apex = (px, py, BZ + 1.12)
    for s in (-1, 1):
        for k in (-1, 1):
            bar(f"Samson_{s}_{k}", (px + s * 0.32, py + k * 0.15, BZ + 0.08), (px, py + k * 0.03, BZ + 1.12), 0.065, steel)
    cyl("SaddleBearing", 0.07, 0.24, (px, py - 0.12, BZ + 1.14), m['iron'], segs=8, axis='y')
    head = (px - 0.80, py, BZ + 1.42)            # horsehead end (raised)
    tail = (px + 0.72, py, BZ + 0.99)
    bar("WalkingBeam", head, tail, 0.13, red)
    ang = math.degrees(math.atan2(head[2] - tail[2], tail[0] - head[0]))
    box("Horsehead", (0.20, 0.15, 0.52), (head[0] - 0.04, py, head[2] - 0.08), red, rot=(0, ang - 8, 0), bevel=0.03)
    wx = head[0] - 0.15                          # pumping wellhead under the horsehead
    cyl("Bridle", 0.012, head[2] - 0.30 - (BZ + 0.42), (wx, py, BZ + 0.42), m['iron'], segs=5)
    cyl("PolishedRod", 0.02, 0.26, (wx, py, BZ + 0.24), steel, segs=6)
    cyl("PumpWellhead", 0.075, 0.24, (wx, py, BZ), pipe, segs=8)
    cyl("WellheadFlange", 0.11, 0.04, (wx, py, BZ + 0.10), m['iron'], segs=8)
    # crank, counterweight and pitman at the tail
    kx = px + 0.62
    cyl("CrankHub", 0.09, 0.26, (kx, py - 0.13, BZ + 0.46), m['iron'], segs=10, axis='y')
    for s in (-1, 1):
        box(f"Counterweight_{s}", (0.44, 0.05, 0.22), (kx + 0.10, py + s * 0.16, BZ + 0.38), m['iron'], rot=(0, 28, 0), bevel=0.02)
        bar(f"Pitman_{s}", (kx + 0.22, py + s * 0.20, BZ + 0.30), (tail[0] - 0.05, py + s * 0.09, tail[2]), 0.04, steel)
    bmesh_box("Motor", (0.30, 0.30, 0.26), (kx + 0.62, py, BZ + 0.21), red, bevel=0.02)
    cyl("MotorPulley", 0.09, 0.05, (kx + 0.62, py - 0.20, BZ + 0.24), m['iron'], segs=10, axis='y')
    bar("Belt", (kx + 0.62, py - 0.18, BZ + 0.31), (kx, py - 0.18, BZ + 0.52), 0.025, mat_plain("Belt", (0.03, 0.03, 0.03)))

    # --- Storage tank ---
    tx, ty, tr, th = 0.82, 0.80, 0.56, 1.05
    cyl("TankBase", tr + 0.06, 0.08, (tx, ty, BZ), m['stone'], segs=20)
    cyl("Tank", tr, th, (tx, ty, BZ + 0.08), tank, segs=20)
    for i, bz in enumerate((0.10, 0.42, 0.74, 1.06)):
        cyl(f"TankHoop_{i}", tr + 0.012, 0.04, (tx, ty, BZ + bz), steel, segs=20)
    cyl("TankRoof", tr + 0.03, 0.16, (tx, ty, BZ + 0.08 + th), steel, segs=20, r_top=0.10)
    cyl("TankHatch", 0.10, 0.06, (tx + 0.15, ty - 0.15, BZ + 0.08 + th + 0.10), m['iron'], segs=8)
    # ladder on the near side
    for s in (-1, 1):
        bar(f"LadderRail_{s}", (tx + tr + 0.03, ty - 0.25 + s * 0.09, BZ + 0.05), (tx + tr + 0.03, ty - 0.25 + s * 0.09, BZ + th + 0.20), 0.025, m['iron'])
    for i in range(6):
        bar(f"LadderRung_{i}", (tx + tr + 0.03, ty - 0.34, BZ + 0.20 + i * 0.18), (tx + tr + 0.03, ty - 0.16, BZ + 0.20 + i * 0.18), 0.02, m['iron'])
    # oil streak under the outlet
    bmesh_box("TankStain", (0.20, 0.02, 0.50), (tx - 0.10, ty - tr + 0.005, BZ + 0.36), black)

    # --- Pipework: pump wellhead and derrick to the tank ---
    pz = BZ + 0.13
    route = [(wx, py + 0.02, pz), (wx, py + 0.42, pz), (0.82, py + 0.42, pz), (0.82, ty - tr + 0.02, pz)]
    for i in range(len(route) - 1):
        beam(f"Pipe_{i}", route[i], route[i + 1], 0.05, pipe, segs=8, smooth=True)
        cyl(f"PipeJoint_{i}", 0.065, 0.13, (route[i + 1][0], route[i + 1][1], pz - 0.065), pipe, segs=8)
    beam("PipeRiser", (0.82, ty - tr + 0.02, pz), (0.82, ty - tr + 0.02, BZ + 0.62), 0.05, pipe, segs=8, smooth=True)
    beam("PipeDerrick", (dx + 0.72, dy, pz), (tx - tr + 0.02, dy, pz), 0.045, pipe, segs=8, smooth=True)
    vx, vy = 0.30, py + 0.42                     # gate valve with a red hand wheel
    cyl("ValveBody", 0.08, 0.20, (vx, vy, pz - 0.04), m['iron'], segs=8)
    cyl("ValveStem", 0.018, 0.16, (vx, vy, pz + 0.16), m['iron'], segs=6)
    cyl("ValveWheel", 0.12, 0.03, (vx, vy, pz + 0.30), red, segs=10)

    # --- Drums and a spill by the front corner ---
    for i, (bx, by) in enumerate(((1.20, -0.98), (0.92, -1.10), (1.14, -0.68))):
        cyl(f"Drum_{i}", 0.13, 0.36, (bx, by, BZ), drum, segs=12)
        cyl(f"DrumBand_{i}", 0.135, 0.05, (bx, by, BZ + 0.16), red, segs=12)
        cyl(f"DrumTop_{i}", 0.11, 0.01, (bx, by, BZ + 0.36), m['iron'], segs=12)
    cyl("Spill", 0.22, 0.008, (0.72, -0.72, BZ), black, segs=10)
