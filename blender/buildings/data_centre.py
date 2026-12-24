"""
Data Centre — 3x3 server hall (digital look).

Low white-panelled hall with a glazed rack gallery along the front, a darker
network core rising at the back, chillers with fans across the roof, a
satellite dish and mast on the core, and blue status lighting on every edge.
"""

import math

import sys
import os
sys.path.insert(0, os.path.join(os.path.dirname(__file__), '..'))

from mathutils import Matrix

from lib.geometry import bmesh_box
from lib.materials import mat_pbr
from lib.parts import box, cyl, bar, beam, dome, mat_plain, mat_emit


def build_data_centre(materials, age='digital'):
    m = materials
    Z = 0.0
    glass = m.get('glass', m['window'])
    metal = m.get('metal', m['iron'])
    panel = mat_pbr("DCPanel", (0.80, 0.82, 0.86), roughness=0.35, metallic=0.15)
    graphite = mat_pbr("DCGraphite", (0.10, 0.11, 0.14), roughness=0.35, metallic=0.4)
    seam = mat_pbr("DCSeam", (0.38, 0.40, 0.45), roughness=0.4, metallic=0.3)
    rack = mat_plain("DCRack", (0.02, 0.02, 0.03), roughness=0.4)
    band = mat_plain("DCBandGlass", (0.03, 0.06, 0.10), roughness=0.06)
    blue = mat_emit("DCBlue", (0.01, 0.22, 1.0), 3.2)
    green = mat_emit("DCGreen", (0.05, 1.0, 0.20), 2.5)
    red = mat_emit("DCRed", (1.0, 0.08, 0.04), 4.0)

    bmesh_box("Ground", (5.5, 5.5, 0.06), (0, 0, Z + 0.03), m['ground'])
    bmesh_box("Foundation", (5.00, 4.90, 0.08), (0, 0, Z + 0.04), m['stone_dark'], bevel=0.02)
    BZ = Z + 0.08

    # --- Server hall ---
    x0, x1, hy, H = -2.25, 1.48, 2.12, 1.45
    cx, w = (x0 + x1) / 2, x1 - x0
    bmesh_box("Hall", (w, 2 * hy, H), (cx, 0, BZ + H / 2), panel, bevel=0.03)
    bmesh_box("HallPlinth", (w + 0.04, 2 * hy + 0.04, 0.12), (cx, 0, BZ + 0.06), graphite)
    bmesh_box("BaseGlow", (w + 0.05, 2 * hy + 0.05, 0.03), (cx, 0, BZ + 0.145), blue)
    bmesh_box("TopBand", (w + 0.03, 2 * hy + 0.03, 0.24), (cx, 0, BZ + H - 0.30), band)
    bmesh_box("TopGlow", (w + 0.05, 2 * hy + 0.05, 0.025), (cx, 0, BZ + H - 0.44), blue)
    bmesh_box("RoofSlab", (w + 0.12, 2 * hy + 0.12, 0.07), (cx, 0, BZ + H + 0.005), panel, bevel=0.02)
    # panel seams and vertical status strips on the long side
    for i in range(1, 8):
        sx = x0 + i * w / 8
        bmesh_box(f"Seam_{i}", (0.02, 0.02, H - 0.60), (sx, -hy - 0.003, BZ + 0.16 + (H - 0.60) / 2), seam)
    for i in range(4):
        sx = x0 + (2 * i + 1) * w / 8
        bmesh_box(f"Strip_{i}", (0.05, 0.03, 0.62), (sx, -hy - 0.006, BZ + 0.58), blue)
        bmesh_box(f"StripCap_{i}", (0.14, 0.035, 0.06), (sx, -hy - 0.006, BZ + 0.92), graphite)

    # --- Network core rising at the back ---
    kx0, kx1, khy, KH = x0, -0.95, 1.25, 2.45
    kcx = (kx0 + kx1) / 2
    bmesh_box("Core", (kx1 - kx0, 2 * khy, KH), (kcx, 0, BZ + KH / 2), graphite, bevel=0.03)
    bmesh_box("CoreCap", (kx1 - kx0 + 0.10, 2 * khy + 0.10, 0.07), (kcx, 0, BZ + KH), panel, bevel=0.02)
    bmesh_box("CoreGlowTop", (kx1 - kx0 + 0.04, 2 * khy + 0.04, 0.03), (kcx, 0, BZ + KH - 0.12), blue)
    for i, y in enumerate((-0.80, -0.40, 0.0, 0.40, 0.80)):      # light slots facing the front
        bmesh_box(f"CoreSlot_{i}", (0.03, 0.07, 0.52), (kx1 + 0.005, y, BZ + H + 0.44), blue)

    # --- Chillers with fans on the hall roof ---
    RZ = BZ + H + 0.04
    for i, ux in enumerate((-0.38, 0.80)):
        for j, uy in enumerate((-1.38, 0.0, 1.38)):
            bmesh_box(f"Chiller_{i}_{j}", (0.84, 0.96, 0.36), (ux, uy, RZ + 0.20), panel, bevel=0.025)
            bmesh_box(f"ChillerBase_{i}_{j}", (0.76, 0.88, 0.05), (ux, uy, RZ + 0.025), graphite)
            for k in range(3):
                bmesh_box(f"Louvre_{i}_{j}_{k}", (0.86, 0.80, 0.03), (ux, uy, RZ + 0.12 + k * 0.08), seam)
            for fy in (-0.24, 0.24):
                cyl(f"FanRing_{i}_{j}_{fy}", 0.19, 0.05, (ux, uy + fy, RZ + 0.375), graphite, segs=14)
                cyl(f"FanHub_{i}_{j}_{fy}", 0.06, 0.03, (ux, uy + fy, RZ + 0.425), panel, segs=8)
                for b in range(3):
                    box(f"FanBlade_{i}_{j}_{fy}_{b}", (0.32, 0.05, 0.012), (ux, uy + fy, RZ + 0.43), seam, rot=(0, 0, b * 60 + 15))
            bmesh_box(f"ChillerLed_{i}_{j}", (0.02, 0.16, 0.03), (ux + 0.425, uy, RZ + 0.30), green)
    for uy in (-0.69, 0.69):          # coolant mains between the chiller rows
        beam(f"Main_{uy}", (kx1, uy, RZ + 0.10), (1.25, uy, RZ + 0.10), 0.05, metal, segs=8, smooth=True)
    bmesh_box("CableTray", (0.16, 2 * hy - 0.5, 0.06), (0.21, 0, RZ + 0.05), seam)

    # --- Glazed rack gallery along the front ---
    gx1, ghy, GH = 2.06, 1.72, 1.12
    gcx = (x1 + gx1) / 2
    bmesh_box("GalleryFloor", (gx1 - x1 + 0.06, 2 * ghy + 0.06, 0.06), (gcx + 0.02, 0, BZ + 0.03), graphite)
    bmesh_box("GalleryBack", (0.03, 2 * ghy, GH), (x1 + 0.015, 0, BZ + GH / 2), graphite)
    bmesh_box("GalleryRoof", (gx1 - x1 + 0.10, 2 * ghy + 0.10, 0.07), (gcx + 0.03, 0, BZ + GH + 0.035), panel, bevel=0.02)
    bmesh_box("GalleryRoofGlow", (gx1 - x1 + 0.11, 2 * ghy + 0.11, 0.02), (gcx + 0.03, 0, BZ + GH - 0.012), blue)
    bmesh_box("GlassFront", (0.03, 2 * ghy, GH - 0.08), (gx1 - 0.02, 0, BZ + 0.06 + (GH - 0.08) / 2), glass)
    for s in (-1, 1):
        bmesh_box(f"GlassEnd_{s}", (gx1 - x1 - 0.04, 0.03, GH - 0.08), (gcx, s * (ghy - 0.015), BZ + 0.06 + (GH - 0.08) / 2), glass)
    for i in range(9):
        my = -ghy + i * 2 * ghy / 8
        bmesh_box(f"Mullion_{i}", (0.04, 0.035, GH - 0.06), (gx1 - 0.005, my, BZ + 0.06 + (GH - 0.06) / 2), panel)
    for i, ry in enumerate((-1.50, -1.07, -0.64, 0.64, 1.07, 1.50)):   # racks; the middle bay is the entrance
        bmesh_box(f"Rack_{i}", (0.30, 0.36, 0.90), (x1 + 0.22, ry, BZ + 0.51), rack)
        for k in range(6):
            led = green if (i + k) % 5 == 0 else blue
            bmesh_box(f"RackLed_{i}_{k}", (0.012, 0.24, 0.035), (x1 + 0.375, ry, BZ + 0.20 + k * 0.13), led)
    bmesh_box("DoorFrame", (0.05, 0.62, 0.92), (gx1 + 0.005, 0, BZ + 0.50), panel)
    bmesh_box("Door", (0.05, 0.50, 0.84), (gx1 + 0.02, 0, BZ + 0.47), band)
    bmesh_box("DoorLed", (0.03, 0.50, 0.03), (gx1 + 0.03, 0, BZ + 0.94), blue)
    bmesh_box("DoorStep", (0.30, 0.90, 0.05), (gx1 + 0.17, 0, BZ + 0.025), panel)

    # --- Satellite dish and mast on the core ---
    DZ = BZ + KH + 0.035
    dxp, dyp = kcx, -0.62
    cyl("DishPed", 0.07, 0.34, (dxp, dyp, DZ), metal, segs=8)
    cyl("DishBase", 0.16, 0.06, (dxp, dyp, DZ), graphite, segs=10)
    aim = Matrix.Translation((dxp, dyp, DZ + 0.52)) @ Matrix.Rotation(math.radians(-45), 4, 'Z') \
        @ Matrix.Rotation(math.radians(52), 4, 'Y')
    dish = dome("Dish", 0.52, (0, 0, -0.16), panel, segs=18, rings=5, zscale=0.30)
    dish.data.transform(aim @ Matrix.Rotation(math.pi, 4, 'X'))
    rim = cyl("DishRim", 0.545, 0.03, (0, 0, 0.125), graphite, segs=18)
    rim.data.transform(aim)
    feed = cyl("DishFeed", 0.035, 0.10, (0, 0, 0.48), m['gold'], segs=8)
    feed.data.transform(aim)
    for k in range(3):
        a = 2 * math.pi * k / 3
        arm = beam(f"DishArm_{k}", (0.48 * math.cos(a), 0.48 * math.sin(a), 0.16), (0, 0, 0.50), 0.012, metal, segs=5)
        arm.data.transform(aim)
    mx, my = kcx, 0.70
    cyl("Mast", 0.03, 1.05, (mx, my, DZ), metal, segs=6)
    for k, mz in enumerate((0.45, 0.75)):
        bar(f"MastArm_{k}", (mx - 0.22, my, DZ + mz), (mx + 0.22, my, DZ + mz), 0.025, metal)
    dome("MastLamp", 0.045, (mx, my, DZ + 1.05), red, segs=8, rings=3)
    bmesh_box("RoofCabinet", (0.40, 0.34, 0.28), (kcx + 0.1, 0.10, DZ + 0.14), panel, bevel=0.02)
    bmesh_box("RoofCabinetLed", (0.02, 0.20, 0.03), (kcx + 0.305, 0.10, DZ + 0.20), blue)

    # --- Bollard lights along the front edge ---
    for i, by in enumerate((-2.05, -1.0, 1.0, 2.05)):
        cyl(f"Bollard_{i}", 0.045, 0.26, (2.34, by, BZ), graphite, segs=8)
        cyl(f"BollardLamp_{i}", 0.05, 0.045, (2.34, by, BZ + 0.26), blue, segs=8)
