"""
Stable — 3x3 timber stable with a paddock (medieval look).

Long plank-and-post stable along the back with four stalls opening onto a
fenced paddock: half doors, horses looking out, hay bales, a water trough and
one horse loose in the yard.
"""

import math

import sys
import os
sys.path.insert(0, os.path.join(os.path.dirname(__file__), '..'))

from lib.geometry import bmesh_box
from lib.materials import mat_pbr
from lib.parts import box, cyl, bar, gable_roof, pydata, mat_plain


def _horse(name, x, y, z, heading, coat, mane, scale=1.0):
    """Blocky low-poly horse standing at (x, y, z), facing `heading` degrees from +X."""
    h = math.radians(heading)
    ch, sh = math.cos(h), math.sin(h)

    def part(tag, size, local, mat, pitch=0.0):
        lx, ly, lz = (c * scale for c in local)
        world = (x + lx * ch - ly * sh, y + lx * sh + ly * ch, z + lz)
        box(f"{name}_{tag}", tuple(s * scale for s in size), world, mat, rot=(0, pitch, heading))

    part("Body", (0.66, 0.24, 0.27), (0, 0, 0.53), coat)
    for i, (lx, ly) in enumerate(((0.25, 0.08), (0.25, -0.08), (-0.26, 0.08), (-0.26, -0.08))):
        part(f"Leg{i}", (0.07, 0.07, 0.42), (lx, ly, 0.21), coat)
        part(f"Hoof{i}", (0.08, 0.08, 0.05), (lx, ly, 0.025), mane)
    part("Neck", (0.34, 0.14, 0.17), (0.38, 0, 0.75), coat, pitch=-55)
    part("Head", (0.28, 0.12, 0.13), (0.55, 0, 0.90), coat, pitch=28)
    part("Mane", (0.30, 0.04, 0.10), (0.33, 0, 0.82), mane, pitch=-55)
    for s in (-1, 1):
        part(f"Ear{s}", (0.04, 0.03, 0.08), (0.46, s * 0.04, 1.02), coat)
    part("Tail", (0.07, 0.07, 0.34), (-0.36, 0, 0.46), mane, pitch=-14)


def _fence_run(prefix, p0, p1, z, mat_post, mat_rail, n, skip=(), first=True):
    """Posts with two rails between p0 and p1 (xy tuples); `skip` = bay indices left open."""
    pts = [(p0[0] + (p1[0] - p0[0]) * i / n, p0[1] + (p1[1] - p0[1]) * i / n) for i in range(n + 1)]
    for i, (px, py) in enumerate(pts):
        if i == 0 and not first:
            continue        # corner post already placed by the previous run
        bmesh_box(f"{prefix}_Post{i}", (0.09, 0.09, 0.62), (px, py, z + 0.31), mat_post)
    for i in range(n):
        if i in skip:
            continue
        (ax, ay), (bx, by) = pts[i], pts[i + 1]
        for rz in (0.26, 0.50):
            bar(f"{prefix}_Rail{i}_{rz}", (ax, ay, z + rz), (bx, by, z + rz), 0.055, mat_rail)


def build_stable(materials, age='medieval'):
    m = materials
    Z = 0.0
    hay = mat_pbr("Hay", (0.88, 0.66, 0.18), roughness=0.9)
    straw = mat_pbr("Straw", (0.62, 0.50, 0.24), roughness=0.95)
    water = mat_plain("TroughWater", (0.08, 0.24, 0.36), roughness=0.08)
    brown = mat_pbr("HorseBrown", (0.62, 0.30, 0.10), roughness=0.6)
    grey = mat_pbr("HorseGrey", (0.78, 0.74, 0.68), roughness=0.6)
    black = mat_pbr("HorseDark", (0.05, 0.035, 0.03), roughness=0.6)
    bay = mat_pbr("HorseBay", (0.42, 0.24, 0.12), roughness=0.6)

    bmesh_box("Ground", (5.5, 5.5, 0.06), (0, 0, Z + 0.03), m['ground'])
    bmesh_box("Yard", (4.80, 4.70, 0.05), (0, 0, Z + 0.025), m['ground'], bevel=0.02)
    bmesh_box("Footing", (2.05, 4.66, 0.14), (-1.36, 0, Z + 0.07), m['stone_dark'], bevel=0.03)
    BZ = Z + 0.14

    # --- Stable shell ---
    xb, xf, hy, H = -2.30, -0.42, 2.22, 1.55
    cx = (xb + xf) / 2
    bmesh_box("WallBack", (0.08, 2 * hy, H), (xb + 0.04, 0, BZ + H / 2), m['wood'])
    for s in (-1, 1):
        bmesh_box(f"WallEnd_{s}", (xf - xb, 0.08, H), (cx, s * (hy - 0.04), BZ + H / 2), m['wood'])
    bmesh_box("StallFloor", (xf - xb - 0.1, 2 * hy - 0.1, 0.03), (cx, 0, BZ + 0.015), straw)

    bays = [-1.665, -0.555, 0.555, 1.665]
    post_y = [-2.22, -1.11, 0.0, 1.11, 2.22]
    for i, y in enumerate(post_y):
        bmesh_box(f"PostF_{i}", (0.13, 0.13, H), (xf, y, BZ + H / 2), m['wood_dark'])
        bmesh_box(f"PostB_{i}", (0.10, 0.10, H), (xb - 0.02, y, BZ + H / 2), m['wood_dark'])
        if 0 < i < 4:
            bmesh_box(f"Partition_{i}", (xf - xb - 0.1, 0.06, 1.05), (cx, y, BZ + 0.525), m['wood_dark'])
    bmesh_box("Header", (0.15, 2 * hy + 0.13, 0.15), (xf, 0, BZ + H - 0.075), m['wood_dark'])
    for i, y in enumerate(post_y[:-1]):      # knee braces at each post
        bar(f"KneeA_{i}", (xf + 0.02, y + 0.07, BZ + H - 0.42), (xf + 0.02, y + 0.36, BZ + H - 0.14), 0.06, m['wood_beam'])
        bar(f"KneeB_{i}", (xf + 0.02, y + 1.04, BZ + H - 0.42), (xf + 0.02, y + 0.75, BZ + H - 0.14), 0.06, m['wood_beam'])

    # Half doors (last stall stands open)
    for i, y in enumerate(bays):
        if i == 3:
            box("DoorOpen", (0.05, 0.92, 0.72), (xf + 0.43, y + 0.36, BZ + 0.36), m['wood_dark'], rot=(0, 0, -70))
            continue
        bmesh_box(f"Door_{i}", (0.05, 0.94, 0.72), (xf + 0.02, y, BZ + 0.36), m['wood'])
        bmesh_box(f"DoorTop_{i}", (0.07, 0.94, 0.06), (xf + 0.03, y, BZ + 0.70), m['wood_dark'])
        bar(f"DoorBrace_{i}", (xf + 0.055, y - 0.42, BZ + 0.08), (xf + 0.055, y + 0.42, BZ + 0.62), 0.05, m['wood_dark'])
        for hz in (0.18, 0.56):
            bmesh_box(f"Hinge_{i}_{hz}", (0.02, 0.20, 0.04), (xf + 0.055, y - 0.36, BZ + hz), m['iron'])

    # End wall facing the camera: cross bracing
    ey = -hy - 0.01
    for a, b in (((xb + 0.1, BZ + 0.08), (xf - 0.1, BZ + H - 0.1)), ((xb + 0.1, BZ + H - 0.1), (xf - 0.1, BZ + 0.08))):
        bar(f"EndBrace_{a[1]:.2f}", (a[0], ey, a[1]), (b[0], ey, b[1]), 0.07, m['wood_dark'])
    bmesh_box("EndSill", (xf - xb, 0.06, 0.09), (cx, ey, BZ + 0.05), m['wood_dark'])
    bmesh_box("EndPlate", (xf - xb + 0.1, 0.07, 0.10), (cx, ey, BZ + H - 0.05), m['wood_dark'])

    # --- Roof with a hay-loft hatch in the gable ---
    RZ = BZ + H
    rh = 1.0
    gable_roof("Roof", xf - xb, 2 * hy, rh, (cx, 0, RZ), m['roof'], ridge='y', overhang=0.32, gable_overhang=0.16)
    bmesh_box("Ridge", (0.07, 2 * hy + 0.36, 0.07), (cx, 0, RZ + rh), m['wood_dark'])
    gy = -hy - 0.17
    half = (xf - xb) / 2 - 0.02
    pydata("Gable", [(cx - half, gy, RZ + 0.02), (cx + half, gy, RZ + 0.02), (cx, gy, RZ + rh * half / (half + 0.34))],
           [(0, 1, 2)], m['wood'])
    bmesh_box("LoftHatch", (0.34, 0.04, 0.38), (cx, gy - 0.02, RZ + 0.24), m['door'])
    bmesh_box("LoftFrame", (0.42, 0.03, 0.05), (cx, gy - 0.02, RZ + 0.45), m['wood_dark'])
    bar("HoistBeam", (cx, gy + 0.05, RZ + 0.62), (cx, gy - 0.42, RZ + 0.62), 0.06, m['wood_dark'])

    # --- Horses in the stalls, heads over the doors ---
    _horse("HorseA", xf - 0.40, bays[0], BZ + 0.03, 0, brown, black, scale=1.12)
    _horse("HorseB", xf - 0.42, bays[2], BZ + 0.03, 0, bay, black, scale=1.12)

    # --- Paddock fence ---
    fx, fy = 2.26, 2.22
    _fence_run("FenceR", (xf + 0.12, -fy), (fx, -fy), Z + 0.05, m['wood_dark'], m['wood'], 4)
    _fence_run("FenceF", (fx, -fy), (fx, fy), Z + 0.05, m['wood_dark'], m['wood'], 6, skip=(3,), first=False)
    _fence_run("FenceL", (fx, fy), (xf + 0.12, fy), Z + 0.05, m['wood_dark'], m['wood'], 4, first=False)
    # gate swung open
    gx0, gy0 = fx, 0.74
    gx1, gy1 = fx + 0.62, 0.42
    for rz in (0.16, 0.34, 0.52):
        bar(f"GateRail_{rz}", (gx0, gy0, Z + 0.05 + rz), (gx1, gy1, Z + 0.05 + rz), 0.05, m['wood'])
    bar("GateBrace", (gx0, gy0, Z + 0.21), (gx1, gy1, Z + 0.57), 0.045, m['wood_dark'])
    bmesh_box("GateStile", (0.07, 0.07, 0.50), (gx1, gy1, Z + 0.34), m['wood_dark'])

    # Loose horse in the yard
    _horse("HorseC", 0.95, 0.55, Z + 0.05, 215, grey, mat_pbr("ManeGrey", (0.30, 0.28, 0.26)), scale=1.15)

    # --- Water trough ---
    tx, ty = 1.72, 1.62
    bmesh_box("Trough", (0.36, 1.00, 0.24), (tx, ty - 0.25, Z + 0.24), m['wood'], bevel=0.02)
    bmesh_box("TroughWater", (0.28, 0.92, 0.02), (tx, ty - 0.25, Z + 0.365), water)
    for dy in (-0.62, 0.12):
        bmesh_box(f"TroughLeg_{dy}", (0.40, 0.08, 0.14), (tx, ty + dy, Z + 0.10), m['wood_dark'])

    # --- Hay bales and a pitchfork by the near fence ---
    for i, (bx, by, bz, rz) in enumerate(((0.25, -1.72, 0.0, 0), (0.85, -1.70, 0.0, 6), (0.55, -1.72, 0.32, -4), (1.55, -1.55, 0.0, 78))):
        box(f"Bale_{i}", (0.54, 0.38, 0.32), (bx, by, Z + 0.21 + bz), hay, rot=(0, 0, rz), bevel=0.03)
        for k in (-0.14, 0.14):
            box(f"BaleTie_{i}_{k}", (0.025, 0.40, 0.33), (bx + k * math.cos(math.radians(rz)), by + k * math.sin(math.radians(rz)), Z + 0.21 + bz),
                straw, rot=(0, 0, rz))
    bar("Fork", (1.18, -2.05, Z + 0.05), (1.10, -2.18, Z + 1.05), 0.03, m['wood'])
    cyl("HayPile", 0.34, 0.14, (-0.05, 0.9, Z + 0.05), hay, segs=9, r_top=0.20)
