"""
Airfield — 4x4 military airstrip corner (modern look).

Corrugated arched hangar with its doors slid open, a concrete apron with a
yellow taxi line leading to a short stretch of marked runway, a small control
tower with a glazed cab, a windsock, a fuel tank and one parked propeller
aircraft.
"""

import math

import sys
import os
sys.path.insert(0, os.path.join(os.path.dirname(__file__), '..'))

from lib.geometry import bmesh_box
from lib.materials import mat_pbr
from lib.parts import (box, cyl, bar, beam, vault, half_disc, extrude_profile, dome,
                       point_glow, mat_plain, mat_emit)


def _aircraft(name, x, y, z, heading, body, accent, dark, glass):
    """Small low-wing propeller monoplane, nose toward `heading` degrees from +X."""
    h = math.radians(heading)
    ch, sh = math.cos(h), math.sin(h)

    def P(lx, ly, lz):
        return (x + lx * ch - ly * sh, y + lx * sh + ly * ch, z + lz)

    beam(f"{name}_Fuselage", P(0.55, 0, 0.42), P(-0.25, 0, 0.42), 0.17, body, segs=10, smooth=True)
    beam(f"{name}_Tail", P(-0.25, 0, 0.42), P(-1.02, 0, 0.50), 0.17, body, segs=10, smooth=True, r2=0.05)
    beam(f"{name}_Cowl", P(0.55, 0, 0.42), P(0.76, 0, 0.42), 0.17, accent, segs=10, smooth=True, r2=0.13)
    beam(f"{name}_Spinner", P(0.76, 0, 0.42), P(0.92, 0, 0.42), 0.07, dark, segs=8, smooth=True, r2=0.012)
    box(f"{name}_Prop", (0.025, 0.92, 0.075), P(0.81, 0, 0.42), dark, rot=(32, 0, heading))
    box(f"{name}_Wing", (0.50, 2.00, 0.055), P(0.15, 0, 0.33), body, rot=(0, 0, heading), bevel=0.015)
    for s in (-1, 1):
        box(f"{name}_Tip{s}", (0.51, 0.22, 0.06), P(0.15, s * 0.90, 0.33), accent, rot=(0, 0, heading), bevel=0.015)
        bar(f"{name}_Strut{s}", P(0.30, s * 0.30, 0.32), P(0.33, s * 0.32, 0.11), 0.04, dark)
        beam(f"{name}_Wheel{s}", P(0.33, s * 0.27, 0.10), P(0.33, s * 0.35, 0.10), 0.10, dark, segs=10, smooth=True)
    box(f"{name}_Tailplane", (0.27, 0.82, 0.04), P(-0.90, 0, 0.50), body, rot=(0, 0, heading))
    box(f"{name}_Fin", (0.30, 0.04, 0.36), P(-0.92, 0, 0.68), accent, rot=(0, -16, heading))
    box(f"{name}_Canopy", (0.46, 0.22, 0.15), P(0.10, 0, 0.60), glass, rot=(0, 0, heading), bevel=0.05)
    beam(f"{name}_TailWheel", P(-0.95, -0.02, 0.05), P(-0.95, 0.02, 0.05), 0.05, dark, segs=8)
    bar(f"{name}_TailStrut", P(-0.95, 0, 0.05), P(-0.90, 0, 0.44), 0.03, dark)


def build_airfield(materials, age='modern'):
    m = materials
    Z = 0.0
    concrete = mat_pbr("ApronConcrete", (0.46, 0.46, 0.44), roughness=0.9)
    asphalt = mat_pbr("Asphalt", (0.075, 0.075, 0.085), roughness=0.9)
    white = mat_plain("PaintWhite", (0.92, 0.92, 0.90), roughness=0.6)
    yellow = mat_plain("PaintYellow", (0.95, 0.68, 0.05), roughness=0.6)
    sheet = mat_pbr("HangarSheet", (0.50, 0.56, 0.52), roughness=0.5, metallic=0.25)
    steel = mat_pbr("HangarSteel", (0.24, 0.27, 0.30), roughness=0.5, metallic=0.3)
    dark = mat_plain("HangarDark", (0.02, 0.02, 0.025), roughness=0.8)
    alu = mat_pbr("AircraftSkin", (0.80, 0.82, 0.84), roughness=0.35, metallic=0.25)
    red = mat_pbr("AircraftRed", (0.62, 0.07, 0.04), roughness=0.45)
    cab = mat_plain("CabGlass", (0.16, 0.36, 0.42), roughness=0.06)
    orange = mat_plain("SockOrange", (0.95, 0.30, 0.03), roughness=0.7)
    beacon = mat_emit("TowerBeacon", (1.0, 0.10, 0.05), 4.0)
    lamp = mat_emit("EdgeLight", (0.25, 0.55, 1.0), 6.0)

    bmesh_box("Ground", (7.0, 7.0, 0.06), (0, 0, Z + 0.03), m['ground'])
    bmesh_box("Apron", (6.70, 6.70, 0.10), (0, 0, Z + 0.05), concrete, bevel=0.03)
    BZ = Z + 0.10
    for i in range(1, 4):          # slab joints
        bmesh_box(f"JointX_{i}", (0.02, 5.25, 0.006), (-3.35 + i * 1.675, 0.72, BZ + 0.001), steel)
        bmesh_box(f"JointY_{i}", (6.66, 0.02, 0.006), (0, -1.90 + i * 1.31, BZ + 0.001), steel)

    # --- Runway strip along the near edge ---
    ry = -2.62
    bmesh_box("Runway", (6.70, 1.42, 0.02), (0, ry, BZ + 0.004), asphalt)
    for i in range(5):
        bmesh_box(f"CentreDash_{i}", (0.62, 0.09, 0.012), (-2.55 + i * 1.10, ry, BZ + 0.012), white)
    for k in range(6):             # threshold bars at the right-hand end
        bmesh_box(f"Threshold_{k}", (0.62, 0.10, 0.012), (2.86, ry - 0.52 + k * 0.208, BZ + 0.013), white)
    for s in (-1, 1):
        bmesh_box(f"EdgeLine_{s}", (6.60, 0.05, 0.012), (0, ry + s * 0.64, BZ + 0.012), white)
    for i in range(6):
        dome(f"EdgeLight_{i}", 0.055, (-3.0 + i * 1.2, ry + 0.80, BZ), lamp, segs=8, rings=3)

    # --- Arched hangar ---
    hx0, hx1, hcy, R = -3.12, 0.42, 1.38, 1.78
    hcx, hl = (hx0 + hx1) / 2, hx1 - hx0
    vault("HangarShell", R, hl, (hcx, hcy, BZ), sheet, axis='x', segs=16, thickness=0.07)
    for i in range(8):
        vault(f"HangarRib_{i}", R + 0.035, 0.07, (hx0 + 0.04 + i * (hl - 0.08) / 7, hcy, BZ), steel, axis='x', segs=16, thickness=0.06)
    bmesh_box("HangarFloor", (hl, 2 * R - 0.1, 0.02), (hcx, hcy, BZ + 0.01), mat_pbr("HangarFloor", (0.20, 0.20, 0.20), roughness=0.8))
    half_disc("HangarBack", R - 0.02, (hx0 + 0.05, hcy, BZ), sheet, facing='x', depth=0.08, segs=16)
    # front wall with a wide door opening
    dw, dh = 1.18, 1.16
    prof = [(R * math.cos(math.pi * i / 20), R * math.sin(math.pi * i / 20)) for i in range(21)]
    prof += [(-dw, 0), (-dw, dh), (dw, dh), (dw, 0)]
    extrude_profile("HangarFront", prof, (hx1 - 0.02, hcy, BZ), sheet, facing='x', depth=0.08)
    bmesh_box("DoorHeader", (0.10, 2 * dw + 0.50, 0.09), (hx1 + 0.03, hcy, BZ + dh + 0.045), steel)
    bmesh_box("DoorTrack", (0.10, 2 * dw + 0.10, 0.03), (hx1 + 0.03, hcy, BZ + 0.015), steel)
    bmesh_box("DoorVoid", (0.04, 2 * dw, dh), (hx1 - 0.10, hcy, BZ + dh / 2), dark)
    for s in (-1, 1):              # door leaves slid most of the way open
        bmesh_box(f"DoorLeaf_{s}", (0.05, 0.46, dh - 0.03), (hx1 + 0.03, hcy + s * (dw - 0.23), BZ + dh / 2), steel)
        for k in range(3):
            bmesh_box(f"DoorLeafRib_{s}_{k}", (0.02, 0.44, 0.04), (hx1 + 0.065, hcy + s * (dw - 0.23), BZ + 0.25 + k * 0.33), sheet)
    cyl("HangarLamp", 0.09, 0.05, (hx1 + 0.03, hcy, BZ + dh + 0.24), mat_emit("HangarLamp", (1.0, 0.85, 0.5), 5.0), segs=10, axis='x')
    bmesh_box("HangarNumber", (0.03, 0.46, 0.20), (hx1 + 0.025, hcy, BZ + dh + 0.52), white)
    point_glow("HangarInside", (hcx + 1.0, hcy, BZ + 1.2), color=(1.0, 0.9, 0.7), energy=30.0)

    # --- Taxi line from the hangar door round to the runway ---
    tz = BZ + 0.008
    bmesh_box("TaxiA", (1.75, 0.07, 0.012), (hx1 + 0.88, hcy, tz), yellow)
    arc = [(2.17 + 0.55 * math.sin(a), hcy - 0.55 + 0.55 * math.cos(a)) for a in [math.pi / 2 * i / 6 for i in range(7)]]
    for i in range(6):
        (ax, ay), (bx, by) = arc[i], arc[i + 1]
        box(f"TaxiArc_{i}", (math.hypot(bx - ax, by - ay) + 0.02, 0.07, 0.012), ((ax + bx) / 2, (ay + by) / 2, tz), yellow,
            rot=(0, 0, math.degrees(math.atan2(by - ay, bx - ax))))
    bmesh_box("TaxiB", (0.07, hcy - 0.55 - (ry + 0.66), 0.012), (2.72, (hcy - 0.55 + ry + 0.66) / 2, tz), yellow)
    bmesh_box("HoldBar", (0.70, 0.07, 0.012), (2.72, ry + 0.95, tz), yellow)

    # --- Parked aircraft on the apron ---
    _aircraft("Plane", 1.62, hcy + 0.05, BZ + 0.01, 270, alu, red, dark, cab)

    # --- Control tower ---
    tx, ty = -2.62, -1.18
    bmesh_box("TowerBase", (1.05, 1.05, 0.55), (tx, ty, BZ + 0.275), m['stone_light'], bevel=0.02)
    bmesh_box("TowerDoor", (0.04, 0.26, 0.42), (tx + 0.53, ty, BZ + 0.21), steel)
    SH = 2.55
    bmesh_box("TowerShaft", (0.66, 0.66, SH), (tx, ty, BZ + 0.55 + SH / 2), m['stone_light'], bevel=0.02)
    for i in range(3):
        bmesh_box(f"TowerSlitX_{i}", (0.03, 0.14, 0.30), (tx + 0.335, ty, BZ + 1.05 + i * 0.72), m['window'])
        bmesh_box(f"TowerSlitY_{i}", (0.14, 0.03, 0.30), (tx, ty - 0.335, BZ + 1.05 + i * 0.72), m['window'])
    GZ = BZ + 0.55 + SH
    bmesh_box("Gallery", (1.30, 1.30, 0.09), (tx, ty, GZ + 0.045), steel, bevel=0.02)
    for sx in (-1, 1):
        for sy in (-1, 1):
            bar(f"RailPost_{sx}_{sy}", (tx + sx * 0.62, ty + sy * 0.62, GZ + 0.09), (tx + sx * 0.62, ty + sy * 0.62, GZ + 0.36), 0.03, steel)
    for s in (-1, 1):
        bar(f"RailX_{s}", (tx - 0.62, ty + s * 0.62, GZ + 0.35), (tx + 0.62, ty + s * 0.62, GZ + 0.35), 0.03, steel)
        bar(f"RailY_{s}", (tx + s * 0.62, ty - 0.62, GZ + 0.35), (tx + s * 0.62, ty + 0.62, GZ + 0.35), 0.03, steel)
    bmesh_box("Cab", (0.92, 0.92, 0.52), (tx, ty, GZ + 0.35), cab)
    for sx in (-1, 1):
        for sy in (-1, 1):
            bmesh_box(f"CabPost_{sx}_{sy}", (0.06, 0.06, 0.54), (tx + sx * 0.45, ty + sy * 0.45, GZ + 0.36), white)
    bmesh_box("CabSill", (0.98, 0.98, 0.10), (tx, ty, GZ + 0.14), white)
    bmesh_box("CabRoof", (1.16, 1.16, 0.10), (tx, ty, GZ + 0.66), white, bevel=0.02)
    cyl("Mast", 0.02, 0.70, (tx + 0.2, ty + 0.2, GZ + 0.71), steel, segs=6)
    dome("Beacon", 0.07, (tx - 0.2, ty - 0.2, GZ + 0.71), beacon, segs=8, rings=3)
    cyl("RadarPost", 0.03, 0.22, (tx - 0.25, ty + 0.25, GZ + 0.71), steel, segs=6)
    box("RadarBar", (0.50, 0.05, 0.14), (tx - 0.25, ty + 0.25, GZ + 1.00), steel, rot=(0, 0, 30))

    # --- Windsock at the far corner ---
    wx, wy = 2.95, 2.95
    cyl("SockPole", 0.03, 1.75, (wx, wy, BZ), white, segs=8)
    seg = [(0.0, 0.17), (0.26, 0.145), (0.52, 0.12), (0.78, 0.095), (1.04, 0.07)]
    for i in range(4):
        a, b = seg[i], seg[i + 1]
        beam(f"Sock_{i}", (wx, wy - 0.03 - a[0], BZ + 1.62 - a[0] * 0.16), (wx, wy - 0.03 - b[0], BZ + 1.62 - b[0] * 0.16), a[1],
             orange if i % 2 == 0 else white, segs=10, smooth=True, r2=b[1])

    # --- Fuel tank on saddles and a few drums ---
    fx, fy = -0.72, -1.08
    cyl("FuelTank", 0.30, 1.10, (fx - 0.55, fy, BZ + 0.46), yellow, segs=14, axis='x')
    for s in (-1, 1):
        dome_x = fx + s * 0.55
        cyl(f"FuelCap_{s}", 0.30, 0.05, (dome_x - (0.05 if s < 0 else 0.0), fy, BZ + 0.46), steel, segs=14, axis='x')
        bmesh_box(f"FuelSaddle_{s}", (0.14, 0.52, 0.26), (fx + s * 0.32, fy, BZ + 0.13), m['stone_light'])
    bar("FuelPipe", (fx, fy - 0.30, BZ + 0.46), (fx, fy - 0.30, BZ + 0.05), 0.04, steel)
    for i, (dx, dy) in enumerate(((0.28, -1.20), (0.52, -1.02), (0.30, -0.90))):
        cyl(f"Drum_{i}", 0.11, 0.30, (dx, dy, BZ), red if i == 1 else steel, segs=10)
