"""
Factory — 3x3 brick works (industrial look).

Brick hall under a four-bay saw-tooth roof with north-light glazing, a boiler
house at the far end carrying two tall brick smokestacks, big sliding loading
doors and a stone dock stacked with crates and barrels.
"""

import math

import sys
import os
sys.path.insert(0, os.path.join(os.path.dirname(__file__), '..'))

from lib.geometry import bmesh_box
from lib.materials import mat_pbr
from lib.parts import box, cyl, bar, arch_panel, pydata, blob, mat_brick, mat_plain


def _crate(name, x, y, z, s, wood, dark, rz=0.0):
    box(name, (s, s, s), (x, y, z + s / 2), wood, rot=(0, 0, rz), bevel=0.01)
    for k, dz in enumerate((0.08 * s, 0.92 * s)):
        box(f"{name}_Band{k}", (s + 0.02, s + 0.02, 0.10 * s), (x, y, z + dz), dark, rot=(0, 0, rz))


def _stack(name, x, y, z, height, brick, pale, soot, iron):
    bmesh_box(f"{name}_Plinth", (0.74, 0.74, 0.55), (x, y, z + 0.275), brick, bevel=0.02)
    bmesh_box(f"{name}_PlinthCap", (0.82, 0.82, 0.08), (x, y, z + 0.59), pale, bevel=0.02)
    cyl(f"{name}_Shaft", 0.29, height, (x, y, z + 0.63), brick, segs=16, r_top=0.19)
    for i, t in enumerate((0.30, 0.58)):
        r = 0.29 + (0.19 - 0.29) * t
        cyl(f"{name}_Hoop{i}", r + 0.012, 0.04, (x, y, z + 0.63 + height * t), iron, segs=16)
    top = z + 0.63 + height
    cyl(f"{name}_Band", 0.215, 0.12, (x, y, top - 0.42), pale, segs=16)
    cyl(f"{name}_Crown", 0.20, 0.26, (x, y, top - 0.26), soot, segs=16, r_top=0.24)
    cyl(f"{name}_Flue", 0.17, 0.02, (x, y, top), mat_plain(f"{name}_FlueDark", (0.005, 0.005, 0.005)), segs=16)


def build_factory(materials, age='industrial'):
    m = materials
    Z = 0.0
    brick = mat_brick("FactoryBrick", (0.50, 0.19, 0.11))
    brick_dk = mat_brick("FactoryBrickDark", (0.36, 0.14, 0.09))
    pale = m['plaster']
    soot = mat_pbr("Soot", (0.05, 0.045, 0.04), roughness=0.9)
    slate = mat_pbr("RoofSheet", (0.20, 0.22, 0.26), roughness=0.55, metallic=0.3)
    green = mat_pbr("DoorGreen", (0.08, 0.22, 0.16), roughness=0.6)
    coal = mat_pbr("Coal", (0.03, 0.03, 0.035), roughness=0.9)
    glass = mat_plain("NorthLight", (0.30, 0.48, 0.60), roughness=0.10)

    bmesh_box("Ground", (5.5, 5.5, 0.06), (0, 0, Z + 0.03), m['ground'])
    bmesh_box("Yard", (4.95, 4.90, 0.12), (0, 0, Z + 0.06), m['stone_dark'], bevel=0.03)
    BZ = Z + 0.12

    # --- Main hall ---
    x0, x1, y0, y1, H = -2.30, 1.15, -2.28, 1.12, 2.0
    cx, cy = (x0 + x1) / 2, (y0 + y1) / 2
    w, d = x1 - x0, y1 - y0
    bmesh_box("Hall", (w, d, H), (cx, cy, BZ + H / 2), brick, bevel=0.015)
    bmesh_box("HallPlinth", (w + 0.08, d + 0.08, 0.26), (cx, cy, BZ + 0.13), brick_dk)
    bmesh_box("HallCornice", (w + 0.10, d + 0.10, 0.10), (cx, cy, BZ + H - 0.05), pale, bevel=0.01)

    # Saw-tooth roof: brick gable profile, sheet-metal slope, glazed vertical face toward +X
    n = 4
    tw, tooth_h = w / n, 0.72
    RZ = BZ + H
    for i in range(n):
        xa, xb = x0 + i * tw, x0 + (i + 1) * tw
        v = [(xa, y0, RZ), (xb, y0, RZ), (xb, y0, RZ + tooth_h), (xa, y1, RZ), (xb, y1, RZ), (xb, y1, RZ + tooth_h)]
        pydata(f"Tooth_{i}", v, [(0, 1, 2), (3, 4, 5), (0, 1, 4, 3), (1, 2, 5, 4), (0, 2, 5, 3)], brick)
        e = 0.07
        sv = [(xa - 0.02, y0 - e, RZ + 0.01), (xb + 0.06, y0 - e, RZ + tooth_h + 0.075),
              (xb + 0.06, y1 + e, RZ + tooth_h + 0.075), (xa - 0.02, y1 + e, RZ + 0.01)]
        sv += [(px, py, pz - 0.05) for (px, py, pz) in sv]
        pydata(f"Slope_{i}", sv, [(0, 1, 2, 3), (4, 5, 6, 7), (0, 1, 5, 4), (1, 2, 6, 5), (2, 3, 7, 6), (3, 0, 4, 7)], slate)
        bmesh_box(f"Glazing_{i}", (0.04, d - 0.30, tooth_h - 0.22), (xb + 0.012, cy, RZ + tooth_h / 2 + 0.03), glass)
        for k in range(9):
            gy = y0 + 0.15 + (d - 0.30) * k / 8
            bmesh_box(f"Mullion_{i}_{k}", (0.03, 0.035, tooth_h - 0.20), (xb + 0.035, gy, RZ + tooth_h / 2 + 0.03), pale)
        bmesh_box(f"GlazingSill_{i}", (0.07, d - 0.24, 0.05), (xb + 0.02, cy, RZ + 0.13), pale)

    # Side wall: arched works windows between brick piers
    for i in range(5):
        px = x0 + 0.10 + i * (w - 0.20) / 4
        bmesh_box(f"PierSide_{i}", (0.20, 0.10, H - 0.10), (px, y0 - 0.03, BZ + (H - 0.10) / 2), brick_dk)
    for i in range(4):
        wx = x0 + 0.10 + (i + 0.5) * (w - 0.20) / 4
        arch_panel(f"WinSideSur_{i}", 0.52, 1.24, (wx, y0 - 0.01, BZ + 0.50), pale, facing='y', depth=0.05)
        arch_panel(f"WinSide_{i}", 0.40, 1.14, (wx, y0 - 0.03, BZ + 0.54), m['window'], facing='y', depth=0.05)
        bmesh_box(f"WinSideBarV_{i}", (0.03, 0.03, 1.08), (wx, y0 - 0.06, BZ + 1.08), pale)
        for hz in (0.86, 1.22):
            bmesh_box(f"WinSideBarH_{i}_{hz}", (0.40, 0.03, 0.03), (wx, y0 - 0.06, BZ + hz), pale)

    # Front wall: two sliding loading doors, piers, name board
    for i, py in enumerate((y0 + 0.10, cy - 0.02, y1 - 0.10)):
        bmesh_box(f"PierFront_{i}", (0.10, 0.20, H - 0.10), (x1 + 0.03, py, BZ + (H - 0.10) / 2), brick_dk)
    door_y = (y0 + 0.10 + cy - 0.02) / 2, (cy - 0.02 + y1 - 0.10) / 2
    for i, dy in enumerate(door_y):
        bmesh_box(f"DoorRail_{i}", (0.06, 1.42, 0.06), (x1 + 0.05, dy, BZ + 1.62), m['iron'])
        bmesh_box(f"DoorLintel_{i}", (0.05, 1.30, 0.12), (x1 + 0.02, dy, BZ + 1.50), pale)
        bmesh_box(f"DoorDark_{i}", (0.04, 1.10, 1.22), (x1 + 0.015, dy, BZ + 0.83), soot)
        open_shift = 0.34 if i == 0 else 0.0     # first door stands part open
        bmesh_box(f"Door_{i}", (0.05, 1.10, 1.26), (x1 + 0.05, dy + open_shift, BZ + 0.85), green)
        for k in (-0.36, 0.0, 0.36):
            bmesh_box(f"DoorBatten_{i}_{k}", (0.02, 0.05, 1.26), (x1 + 0.08, dy + open_shift + k, BZ + 0.85), m['wood_dark'])
        bar(f"DoorBrace_{i}", (x1 + 0.085, dy + open_shift - 0.52, BZ + 0.28), (x1 + 0.085, dy + open_shift + 0.52, BZ + 1.42), 0.05, m['wood_dark'])
    bmesh_box("NameBoard", (0.04, 2.30, 0.20), (x1 + 0.02, cy, BZ + 1.80), pale)

    # --- Boiler house with two smokestacks at the far end ---
    bx0, bx1, by1, BH = -1.55, 1.15, 2.28, 1.45
    bcx, bcy = (bx0 + bx1) / 2, (y1 + by1) / 2
    bmesh_box("Boiler", (bx1 - bx0, by1 - y1, BH), (bcx, bcy, BZ + BH / 2), brick, bevel=0.015)
    bmesh_box("BoilerPlinth", (bx1 - bx0 + 0.06, by1 - y1 + 0.06, 0.26), (bcx, bcy + 0.01, BZ + 0.13), brick_dk)
    bmesh_box("BoilerRoof", (bx1 - bx0 + 0.14, by1 - y1 + 0.10, 0.09), (bcx, bcy + 0.03, BZ + BH + 0.045), slate)
    arch_panel("BoilerDoorSur", 0.56, 1.02, (bx1 + 0.01, bcy, BZ + 0.02), pale, facing='x', depth=0.05)
    arch_panel("BoilerDoor", 0.44, 0.94, (bx1 + 0.03, bcy, BZ + 0.02), soot, facing='x', depth=0.05)
    _stack("StackA", 0.55, bcy, BZ + BH + 0.09, 3.75, brick, pale, soot, m['iron'])
    _stack("StackB", -0.85, bcy, BZ + BH + 0.09, 3.15, brick, pale, soot, m['iron'])
    # steam pipe from the boiler house up into the hall
    bar("SteamPipe", (0.0, y1 + 0.35, BZ + BH + 0.09), (0.0, y1 + 0.35, BZ + H + 0.35), 0.07, m['iron'])
    bar("SteamPipe2", (0.0, y1 + 0.35, BZ + H + 0.35), (0.0, y1 - 0.20, BZ + H + 0.35), 0.07, m['iron'])

    # --- Loading dock with goods ---
    dx0, dx1 = x1, 2.02
    dcx = (dx0 + dx1) / 2
    DZ = BZ + 0.22
    bmesh_box("Dock", (dx1 - dx0, d - 0.30, 0.22), (dcx + 0.01, cy, BZ + 0.11), m['stone'], bevel=0.02)
    bmesh_box("DockEdge", (0.10, d - 0.26, 0.07), (dx1 + 0.01, cy, DZ - 0.035), m['wood_dark'])
    for i in range(2):
        bmesh_box(f"DockStep_{i}", (0.50, 0.16, 0.11), (dcx + 0.10, y1 - 0.07 + i * 0.16, BZ + 0.165 - i * 0.11), m['stone'])
    _crate("CrateA", dcx - 0.05, y0 + 0.55, DZ, 0.42, m['wood'], m['wood_dark'], rz=4)
    _crate("CrateB", dcx + 0.12, y0 + 1.05, DZ, 0.36, m['wood'], m['wood_dark'], rz=-8)
    _crate("CrateC", dcx - 0.03, y0 + 0.60, DZ + 0.42, 0.32, m['wood'], m['wood_dark'], rz=18)
    _crate("CrateD", dcx + 0.10, cy + 0.05, DZ, 0.38, m['wood'], m['wood_dark'], rz=10)
    for i, (qx, qy) in enumerate(((dcx - 0.10, y1 - 0.62), (dcx + 0.18, y1 - 0.50), (dcx + 0.05, y1 - 0.92))):
        cyl(f"Barrel_{i}", 0.13, 0.34, (qx, qy, DZ), m['wood_dark'], segs=10)
        cyl(f"BarrelHoop_{i}", 0.135, 0.03, (qx, qy, DZ + 0.22), m['iron'], segs=10)
    # crates waiting in the yard and coal for the boilers
    _crate("CrateYard1", 2.18, y0 + 0.50, BZ, 0.36, m['wood'], m['wood_dark'], rz=-6)
    _crate("CrateYard2", 2.20, y0 + 0.95, BZ, 0.30, m['wood'], m['wood_dark'], rz=22)
    blob("CoalHeap", 0.36, (1.72, bcy + 0.05, BZ + 0.02), coal, seed=5, noise=0.22, subdiv=2, scale=(1, 1, 0.55), z_min=BZ)
