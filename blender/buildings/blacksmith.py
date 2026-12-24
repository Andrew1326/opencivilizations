"""
Blacksmith — 2x2 stone forge (medieval look, used for every age until more
variants exist).

Stone hall with a wide open front, a hearth with glowing coals just inside the
opening, a big chimney through the front roof slope, and the smith's kit on
the apron: anvil on a stump, quench barrel, weapon rack on the side wall.
"""

import math

import sys
import os
sys.path.insert(0, os.path.join(os.path.dirname(__file__), '..'))

from lib.geometry import bmesh_box, bmesh_prism, bmesh_cone
from lib.materials import mat_pbr
from lib.parts import box, cyl, bar, gable_roof, pydata, blob, point_glow, mat_emit, mat_plain


def build_blacksmith(materials, age='medieval'):
    m = materials
    Z = 0.0
    steel = mat_pbr("SmithSteel", (0.80, 0.82, 0.86), roughness=0.32, metallic=0.35)
    ember = mat_emit("Ember", (1.0, 0.24, 0.03), 5.0)
    coal = mat_pbr("Coal", (0.03, 0.03, 0.035), roughness=0.9)
    water = mat_plain("QuenchWater", (0.08, 0.22, 0.32), roughness=0.08)

    bmesh_box("Ground", (3.5, 3.5, 0.06), (0, 0, Z + 0.03), m['ground'])
    bmesh_box("Found", (3.15, 3.05, 0.14), (0, 0, Z + 0.07), m['stone_dark'], bevel=0.03)
    BZ = Z + 0.14

    # --- Hall shell: back, two sides, open front with piers and a timber lintel ---
    H = 1.75
    x0, x1 = -1.45, 0.75
    hy = 1.30
    t = 0.18
    cx = (x0 + x1) / 2
    bmesh_box("WallB", (t, 2 * hy - 2 * t + 0.02, H), (x0 + t / 2, 0, BZ + H / 2), m['stone'], bevel=0.02)
    bmesh_box("WallR", (x1 - x0, t, H), (cx, -hy + t / 2, BZ + H / 2), m['stone'], bevel=0.02)
    bmesh_box("WallL", (x1 - x0, t, H), (cx, hy - t / 2, BZ + H / 2), m['stone'], bevel=0.02)
    for s in (-1, 1):
        bmesh_box(f"Pier_{s}", (0.24, 0.30, H), (x1 - 0.10, s * (hy - 0.12), BZ + H / 2), m['stone_upper'], bevel=0.02)
    bmesh_box("Lintel", (0.26, 2 * hy + 0.1, 0.24), (x1 - 0.09, 0, BZ + H - 0.12), m['wood_beam'])
    for s in (-1, 1):  # knee braces under the lintel
        bar(f"Brace_{s}", (x1 - 0.02, s * (hy - 0.32), BZ + 1.05), (x1 - 0.02, s * (hy - 0.75), BZ + H - 0.24),
            0.09, m['wood_dark'])
    bmesh_box("Floor", (x1 - x0 - 0.2, 2 * hy - 0.2, 0.03), (cx, 0, BZ + 0.015), m['stone_trim'])

    # --- Roof (ridge along Y) with a plastered, timbered gable on the visible end ---
    RZ = BZ + H
    rh = 1.05
    gable_roof("Roof", x1 - x0, 2 * hy, rh, (cx, 0, RZ), m['roof'], ridge='y', overhang=0.16, gable_overhang=0.10)
    bmesh_box("Ridge", (0.07, 2 * hy + 0.24, 0.07), (cx, 0, RZ + rh), m['wood_dark'])
    gy = -hy - 0.11
    pydata("Gable", [(cx - 0.95, gy, RZ + 0.03), (cx + 0.95, gy, RZ + 0.03), (cx, gy, RZ + 0.86)], [(0, 1, 2)], m['plaster'])
    bar("GableTie", (cx - 1.05, gy - 0.02, RZ + 0.04), (cx + 1.05, gy - 0.02, RZ + 0.04), 0.07, m['wood_beam'])
    bar("GablePost", (cx, gy - 0.02, RZ + 0.04), (cx, gy - 0.02, RZ + 0.84), 0.07, m['wood_beam'])
    for s in (-1, 1):
        bar(f"Rafter_{s}", (cx + s * 1.24, gy - 0.02, RZ + 0.01), (cx, gy - 0.02, RZ + rh - 0.02), 0.08, m['wood_dark'])

    # --- Hearth just inside the opening, hood and chimney above it ---
    hx, hyy = 0.02, 0.62
    bmesh_box("Hearth", (0.74, 0.90, 0.50), (hx, hyy, BZ + 0.25), m['stone'], bevel=0.03)
    bmesh_box("Coals", (0.56, 0.72, 0.07), (hx, hyy, BZ + 0.52), coal)
    bmesh_box("Fire", (0.44, 0.60, 0.16), (hx + 0.02, hyy - 0.02, BZ + 0.60), ember)
    for dx, dy in ((-0.31, -0.39), (-0.31, 0.39), (0.31, 0.39)):
        bmesh_box(f"HoodPost_{dx}_{dy}", (0.12, 0.12, 0.55), (hx + dx, hyy + dy, BZ + 0.775), m['stone_dark'])
    bmesh_box("Hood", (0.80, 0.96, H - 1.05 + 0.05), (hx, hyy, BZ + 1.05 + (H - 1.05) / 2), m['stone_dark'], bevel=0.03)
    point_glow("ForgeGlow", (hx + 0.30, hyy - 0.35, BZ + 0.85), energy=45.0)
    point_glow("ForgeGlow2", (hx + 0.75, hyy - 0.75, BZ + 0.55), energy=14.0)

    ch = 2.15
    bmesh_box("Chimney", (0.62, 0.62, ch), (hx, hyy, RZ + ch / 2), m['stone'], bevel=0.03)
    bmesh_box("ChimBand", (0.72, 0.72, 0.10), (hx, hyy, RZ + ch - 0.22), m['stone_dark'], bevel=0.02)
    bmesh_box("ChimCap", (0.74, 0.74, 0.12), (hx, hyy, RZ + ch + 0.02), m['stone_dark'], bevel=0.02)
    bmesh_box("ChimFlue", (0.42, 0.42, 0.05), (hx, hyy, RZ + ch + 0.09), ember)
    for i, (dx, dy) in enumerate(((-0.22, -0.22), (0.22, -0.22), (-0.22, 0.22), (0.22, 0.22))):
        bmesh_box(f"ChimPot_{i}", (0.14, 0.14, 0.16), (hx + dx, hyy + dy, RZ + ch + 0.14), m['stone_dark'])

    # --- Anvil on a stump ---
    ax, ay = 1.20, 0.72
    cyl("Stump", 0.17, 0.30, (ax, ay, BZ), m['wood_dark'], segs=10)
    bmesh_box("AnvilFoot", (0.20, 0.24, 0.06), (ax, ay, BZ + 0.33), m['iron'])
    bmesh_box("AnvilWaist", (0.11, 0.14, 0.10), (ax, ay, BZ + 0.41), m['iron'])
    bmesh_box("AnvilFace", (0.17, 0.38, 0.09), (ax, ay, BZ + 0.50), m['iron'], bevel=0.01)
    cyl("AnvilHorn", 0.008, 0.20, (ax, ay - 0.39, BZ + 0.50), m['iron'], segs=8, r_top=0.045, axis='y')
    # hammer resting on the anvil
    bar("HammerShaft", (ax + 0.02, ay - 0.10, BZ + 0.56), (ax + 0.22, ay + 0.14, BZ + 0.56), 0.03, m['wood'])
    bmesh_box("HammerHead", (0.07, 0.12, 0.07), (ax + 0.02, ay - 0.10, BZ + 0.57), steel)

    # --- Quench barrel ---
    qx, qy = 1.22, -0.98
    cyl("Barrel", 0.21, 0.46, (qx, qy, BZ), m['wood'], segs=12)
    for z in (0.08, 0.36):
        cyl(f"Hoop_{z}", 0.22, 0.04, (qx, qy, BZ + z), m['iron'], segs=12)
    cyl("Water", 0.18, 0.02, (qx, qy, BZ + 0.455), water, segs=12)
    bar("Tongs", (qx + 0.05, qy + 0.05, BZ + 0.30), (qx + 0.16, qy + 0.22, BZ + 0.74), 0.025, m['iron'])

    # --- Weapon rack against the side wall ---
    ry = -hy - 0.13
    for x in (-1.15, -0.15):
        bmesh_box(f"RackPost_{x}", (0.07, 0.07, 1.05), (x, ry, BZ + 0.525), m['wood_dark'])
    for z in (0.35, 0.95):
        bmesh_box(f"RackRail_{z}", (1.12, 0.06, 0.07), (-0.65, ry - 0.02, BZ + z), m['wood'])
    for i, x in enumerate((-1.0, -0.82, -0.64)):   # swords, point down
        bmesh_box(f"Blade_{i}", (0.055, 0.02, 0.72), (x, ry - 0.07, BZ + 0.50), steel)
        bmesh_box(f"Guard_{i}", (0.17, 0.035, 0.035), (x, ry - 0.07, BZ + 0.87), m['gold'])
        bmesh_box(f"Grip_{i}", (0.04, 0.035, 0.16), (x, ry - 0.07, BZ + 0.96), m['wood_dark'])
    for i, x in enumerate((-0.44, -0.30)):         # spears
        bar(f"Spear_{i}", (x, ry - 0.07, BZ + 0.02), (x, ry - 0.07, BZ + 1.45), 0.03, m['wood'])
        bmesh_cone(f"SpearTip_{i}", 0.045, 0.20, 6, (x, ry - 0.07, BZ + 1.45), steel, smooth=False)
    # round shield hung on the wall
    cyl("Shield", 0.27, 0.05, (0.28, -hy - 0.06, BZ + 0.95), m['banner'], segs=14, axis='y')
    cyl("ShieldRim", 0.29, 0.03, (0.28, -hy - 0.04, BZ + 0.95), m['iron'], segs=14, axis='y')
    cyl("ShieldBoss", 0.08, 0.05, (0.28, -hy - 0.10, BZ + 0.95), steel, segs=8, axis='y')

    # --- Fuel: charcoal heap by the far pier, split logs by the near pier ---
    blob("CharcoalHeap", 0.26, (1.15, 1.22, BZ + 0.02), coal, seed=3, noise=0.25, subdiv=2, scale=(1, 1, 0.6), z_min=BZ)
    for i, (dy, dz) in enumerate(((0.0, 0.0), (0.13, 0.0), (0.065, 0.11))):
        cyl(f"Log_{i}", 0.06, 0.42, (0.80, -0.52 + dy, BZ + 0.06 + dz), m['wood'], segs=6, axis='x')
