"""
Castle — 4x4 fortified keep (medieval look).

Square curtain wall with a wall-walk and crenellations, four round corner
turrets with conical roofs, a projecting gatehouse with an arched gate and
iron portcullis, and a tall square keep in the middle that overtops
everything else. Banners hang from the keep, the walls and every roof.
"""

import math

import sys
import os
sys.path.insert(0, os.path.join(os.path.dirname(__file__), '..'))

from lib.geometry import bmesh_box, bmesh_prism, bmesh_cone
from lib.parts import box, cyl, bar, hip_roof, arch_panel, merlons, flag, pydata, mat_plain


def _hanging_banner(name, x, y, z_top, length, width, facing, cloth, trim):
    """Long cloth banner hung flat against a wall, with a gold bar and a forked tail."""
    off = 0.035
    if facing == 'x':
        v = [(x + off, y - width / 2, z_top), (x + off, y + width / 2, z_top),
             (x + off, y + width / 2, z_top - length), (x + off, y, z_top - length + width * 0.45),
             (x + off, y - width / 2, z_top - length)]
        bmesh_box(f"{name}_Rod", (0.05, width + 0.14, 0.05), (x + off, y, z_top + 0.02), trim)
        bmesh_box(f"{name}_Bar", (0.02, width, 0.07), (x + off + 0.01, y, z_top - length * 0.30), trim)
    else:
        v = [(x - width / 2, y - off, z_top), (x + width / 2, y - off, z_top),
             (x + width / 2, y - off, z_top - length), (x, y - off, z_top - length + width * 0.45),
             (x - width / 2, y - off, z_top - length)]
        bmesh_box(f"{name}_Rod", (width + 0.14, 0.05, 0.05), (x, y - off, z_top + 0.02), trim)
        bmesh_box(f"{name}_Bar", (width, 0.02, 0.07), (x, y - off - 0.01, z_top - length * 0.30), trim)
    pydata(f"{name}_Cloth", v, [(0, 1, 2, 3, 4)], cloth)


def _turret(name, x, y, z, r, h, m, flag_dir):
    cyl(f"{name}_Batter", r + 0.12, 0.45, (x, y, z), m['stone_dark'], segs=16, r_top=r)
    cyl(f"{name}_Body", r, h, (x, y, z), m['stone'], segs=16)
    for i, bz in enumerate((1.15, 2.25)):
        cyl(f"{name}_Band{i}", r + 0.035, 0.07, (x, y, z + bz), m['stone_dark'], segs=16)
    cyl(f"{name}_Corbel", r + 0.03, 0.22, (x, y, z + h - 0.22), m['stone_upper'], segs=16, r_top=r + 0.16)
    cyl(f"{name}_Deck", r + 0.16, 0.10, (x, y, z + h), m['stone_dark'], segs=16)
    for i in range(8):
        a = 2 * math.pi * (i + 0.5) / 8
        box(f"{name}_Merlon{i}", (0.16, 0.26, 0.28), (x + (r + 0.07) * math.cos(a), y + (r + 0.07) * math.sin(a), z + h + 0.24),
            m['stone'], rot=(0, 0, math.degrees(a)))
    bmesh_cone(f"{name}_Roof", r - 0.02, 1.05, 14, (x, y, z + h + 0.10), m['roof'])
    cyl(f"{name}_RoofKnob", 0.05, 0.10, (x, y, z + h + 1.12), m['gold'], segs=6)
    flag(f"{name}_Flag", (x, y, z + h + 1.15), m['banner'], m['wood_dark'], pole_h=0.75, w=0.42, h=0.26, direction=flag_dir)
    # arrow slits toward the two visible sides
    for i, a in enumerate((0.0, -math.pi / 2, -math.pi / 4)):
        box(f"{name}_Slit{i}", (0.04, 0.07, 0.42), (x + (r + 0.005) * math.cos(a), y + (r + 0.005) * math.sin(a), z + 1.72),
            m['window'], rot=(0, 0, math.degrees(a)))


def build_castle(materials, age='medieval'):
    m = materials
    Z = 0.0
    dark = mat_plain("GateDark", (0.015, 0.012, 0.01), roughness=0.9)

    bmesh_box("Ground", (7.0, 7.0, 0.06), (0, 0, Z + 0.03), m['ground'])
    bmesh_box("Base1", (6.75, 6.75, 0.14), (0, 0, Z + 0.07), m['stone_dark'], bevel=0.04)
    bmesh_box("Base2", (6.35, 6.35, 0.12), (0, 0, Z + 0.20), m['stone_dark'], bevel=0.04)
    BZ = Z + 0.26

    # --- Curtain wall ---
    hw, wt, WH = 2.68, 0.40, 2.10
    run = 2 * hw - 1.0
    for tag, pos, size in (("F", (hw - wt / 2, 0), (wt, run)), ("B", (-hw + wt / 2, 0), (wt, run)),
                           ("R", (0, -hw + wt / 2), (run, wt)), ("L", (0, hw - wt / 2), (run, wt))):
        bmesh_box(f"Wall{tag}", (size[0], size[1], WH), (pos[0], pos[1], BZ + WH / 2), m['stone'], bevel=0.02)
        bmesh_box(f"WallFoot{tag}", (size[0] + 0.14, size[1] + (0.14 if size[1] == wt else 0), 0.32),
                  (pos[0], pos[1], BZ + 0.16), m['stone_dark'], bevel=0.03)
        bmesh_box(f"Walk{tag}", (size[0] + 0.16, size[1] + (0.16 if size[1] == wt else 0), 0.10),
                  (pos[0], pos[1], BZ + WH + 0.05), m['stone_upper'], bevel=0.02)
    MZ = BZ + WH + 0.10
    merlons("MerFB", 0, 0, hw + 0.07, hw - 0.78, MZ, m['stone'], size=0.24, height=0.30, depth=0.18, sides='FB')
    merlons("MerLR", 0, 0, hw - 0.78, hw + 0.07, MZ, m['stone'], size=0.24, height=0.30, depth=0.18, sides='LR')
    bmesh_box("Courtyard", (2 * hw - 0.6, 2 * hw - 0.6, 0.04), (0, 0, BZ + 0.02), m['ground'])

    # --- Corner turrets ---
    TH = 3.35
    tc = hw - 0.12
    _turret("TurretFR", tc, -tc, BZ, 0.70, TH, m, (0.7, 0.7))
    _turret("TurretFL", tc, tc, BZ, 0.70, TH, m, (0.7, 0.7))
    _turret("TurretBR", -tc, -tc, BZ, 0.70, TH, m, (0.7, 0.7))
    _turret("TurretBL", -tc, tc, BZ, 0.70, TH, m, (0.7, 0.7))

    # --- Gatehouse on the front wall ---
    gx0, gx1, ghw, GH = hw - 0.55, hw + 0.42, 0.92, 2.85
    gcx = (gx0 + gx1) / 2
    bmesh_box("Gatehouse", (gx1 - gx0, 2 * ghw, GH), (gcx, 0, BZ + GH / 2), m['stone_upper'], bevel=0.02)
    bmesh_box("GateFoot", (gx1 - gx0 + 0.12, 2 * ghw + 0.12, 0.32), (gcx, 0, BZ + 0.16), m['stone_dark'], bevel=0.03)
    bmesh_box("GateCorbel", (gx1 - gx0 + 0.16, 2 * ghw + 0.16, 0.12), (gcx, 0, BZ + GH - 0.02), m['stone_dark'], bevel=0.02)
    merlons("GateMer", gcx, 0, (gx1 - gx0) / 2 + 0.08, ghw + 0.08, BZ + GH + 0.04, m['stone'], size=0.22, height=0.28, depth=0.16)
    aw, ah = 0.92, 1.62
    arch_panel("GateArchTrim", aw + 0.26, ah + 0.13, (gx1 + 0.005, 0, BZ), m['stone_light'], facing='x', depth=0.05)
    arch_panel("GateOpening", aw, ah, (gx1 + 0.02, 0, BZ), dark, facing='x', depth=0.05)
    # portcullis: iron grid, part raised
    px = gx1 + 0.06
    r = aw / 2
    for i in range(5):
        u = -r + aw * (i + 0.5) / 5
        top = (ah - r) + math.sqrt(max(r * r - u * u, 0.0))
        bar(f"PortV_{i}", (px, u, BZ + 0.42), (px, u, BZ + top - 0.02), 0.05, m['iron'])
        bmesh_cone(f"PortTip_{i}", 0.04, -0.12, 4, (px, u, BZ + 0.42), m['iron'], smooth=False)
    for i, hz in enumerate((0.62, 0.92, 1.20)):
        half = r if hz <= ah - r else math.sqrt(max(r * r - (hz - (ah - r)) ** 2, 0.0))
        bar(f"PortH_{i}", (px, -half, BZ + hz), (px, half, BZ + hz), 0.05, m['iron'])
    # shield above the arch, slits either side
    cyl("GateShield", 0.20, 0.05, (gx1 + 0.02, 0, BZ + 2.22), m['banner'], segs=12, axis='x')
    cyl("GateShieldBoss", 0.08, 0.05, (gx1 + 0.05, 0, BZ + 2.22), m['gold'], segs=8, axis='x')
    for s in (-1, 1):
        bmesh_box(f"GateSlit_{s}", (0.04, 0.07, 0.40), (gx1 + 0.01, s * 0.66, BZ + 1.95), m['window'])
    # approach ramp
    box("Ramp", (0.60, 1.20, 0.07), (gx1 + 0.26, 0, BZ - 0.10), m['wood'], rot=(0, 14, 0))
    for s in (-1, 1):
        bmesh_box(f"RampCurb_{s}", (0.56, 0.10, 0.14), (gx1 + 0.26, s * 0.66, Z + 0.21), m['stone_dark'])

    # Banners on the curtain wall
    for s in (-1, 1):
        _hanging_banner(f"WallBannerF_{s}", hw, s * 1.50, BZ + WH - 0.12, 1.15, 0.40, 'x', m['banner'], m['gold'])
    for x in (-1.05, 1.05):
        _hanging_banner(f"WallBannerR_{x}", x, -hw, BZ + WH - 0.12, 1.15, 0.40, 'y', m['banner'], m['gold'])

    # --- Central keep ---
    kh, KH = 1.28, 5.05
    bmesh_box("KeepBatter", (2 * kh + 0.30, 2 * kh + 0.30, 0.55), (0, 0, BZ + 0.275), m['stone_dark'], bevel=0.04)
    bmesh_box("Keep", (2 * kh, 2 * kh, KH), (0, 0, BZ + KH / 2), m['stone'], bevel=0.02)
    for sx in (-1, 1):
        for sy in (-1, 1):
            bmesh_box(f"KeepButt_{sx}_{sy}", (0.36, 0.36, KH - 0.1), (sx * (kh - 0.08), sy * (kh - 0.08), BZ + (KH - 0.1) / 2),
                      m['stone_upper'], bevel=0.02)
    bmesh_box("KeepCourse", (2 * kh + 0.08, 2 * kh + 0.08, 0.09), (0, 0, BZ + 2.72), m['stone_dark'])
    bmesh_box("KeepCorbel", (2 * kh + 0.30, 2 * kh + 0.30, 0.16), (0, 0, BZ + KH - 0.08), m['stone_dark'], bevel=0.02)
    bmesh_box("KeepDeck", (2 * kh + 0.44, 2 * kh + 0.44, 0.10), (0, 0, BZ + KH + 0.05), m['stone_upper'], bevel=0.02)
    KZ = BZ + KH + 0.10
    merlons("KeepMer", 0, 0, kh + 0.22, kh + 0.22, KZ, m['stone'], size=0.26, height=0.34, depth=0.18)
    hip_roof("KeepRoof", 2 * kh - 0.25, 2 * kh - 0.25, 1.25, (0, 0, KZ + 0.02), m['roof'], overhang=0.0)
    cyl("KeepKnob", 0.06, 0.12, (0, 0, KZ + 1.24), m['gold'], segs=6)
    flag("KeepFlag", (0, 0, KZ + 1.30), m['banner'], m['wood_dark'], pole_h=1.25, w=0.78, h=0.46, direction=(0.7, 0.7))

    # Keep windows, slits and long banners on both visible faces
    for facing in ('x', 'y'):
        for s in (-1, 1):
            if facing == 'x':
                arch_panel(f"KeepWinSurX_{s}", 0.40, 0.84, (kh + 0.01, s * 0.62, BZ + 3.42), m['stone_light'], facing='x', depth=0.05)
                arch_panel(f"KeepWinX_{s}", 0.26, 0.72, (kh + 0.03, s * 0.62, BZ + 3.47), m['window'], facing='x', depth=0.05)
                bmesh_box(f"KeepSlitX_{s}", (0.04, 0.07, 0.42), (kh + 0.01, s * 0.62, BZ + 2.10), m['window'])
            else:
                arch_panel(f"KeepWinSurY_{s}", 0.40, 0.84, (s * 0.62, -kh - 0.01, BZ + 3.42), m['stone_light'], facing='y', depth=0.05)
                arch_panel(f"KeepWinY_{s}", 0.26, 0.72, (s * 0.62, -kh - 0.03, BZ + 3.47), m['window'], facing='y', depth=0.05)
                bmesh_box(f"KeepSlitY_{s}", (0.07, 0.04, 0.42), (s * 0.62, -kh - 0.01, BZ + 2.10), m['window'])
    _hanging_banner("KeepBannerX", kh, 0, BZ + 4.55, 1.75, 0.50, 'x', m['banner'], m['gold'])
    _hanging_banner("KeepBannerY", 0, -kh, BZ + 4.55, 1.75, 0.50, 'y', m['banner'], m['gold'])
