"""
Tank — boxy early-industrial tank.

Riveted olive hull between two tall track units that rise toward the front, a
flat-topped casemate, and a small eight-sided turret with a short gun. Road
wheels and tread cleats in bare steel.

Animations:
  move   — 8 frames: tread cleats advance one link per loop, hull bobs
  attack — 8 frames: gun recoils with a muzzle flash on frame 1, hull rocks back
"""

import math

from .unit_kit import (
    Animation, UnitRig, clear_prefix, mat, joint, box, cyl, ball,
    prism_x, studs, path_points, set_rot, set_visible, keyed,
)

P = "Tank"

# Track outline in the (y, z) plane, front is -y. Listed front-top → rear → bottom.
TRACK = [(-1.08, 0.44), (-0.98, 0.66), (-0.74, 0.76), (0.80, 0.68), (1.02, 0.56),
         (1.08, 0.34), (0.98, 0.12), (0.78, 0.0), (-0.66, 0.0), (-0.96, 0.18)]
TRACK_X = 0.56          # centre of each track unit
TRACK_W = 0.34
CLEAT_SPACING = 0.19
SCALE = 0.93           # leaves room in the cell for the shadow and the muzzle flash


def _materials():
    return {
        'olive':  mat(P + "Olive",   (0.30, 0.36, 0.14), 0.7),
        'olive2': mat(P + "OliveDk", (0.21, 0.26, 0.10), 0.75),
        'steel':  mat(P + "Steel",   (0.38, 0.40, 0.42), 0.5, metallic=0.6),
        'track':  mat(P + "Track",   (0.10, 0.10, 0.11), 0.7, metallic=0.3),
        'rivet':  mat(P + "Rivet",   (0.52, 0.56, 0.40), 0.5, metallic=0.3),
        'flash':  mat(P + "Flash",   (1.00, 0.32, 0.02), 0.5, emission=2.6),
        'flash2': mat(P + "FlashHot", (1.00, 0.62, 0.10), 0.5, emission=4.5),
        'smoke':  mat(P + "Smoke",   (0.45, 0.43, 0.40), 1.0, alpha=0.55),
    }


def _shrink(outline, k, cy=0.0, cz=0.38):
    return [(cy + (y - cy) * k, cz + (z - cz) * k) for y, z in outline]


def _build(root, m):
    T = {}
    hull = joint(P + "Hull", root)
    T['hull'] = hull

    # Track units: dark band with an olive side plate inside it, wheels on the plate
    cleats = []
    for sx in (1, -1):
        x = sx * TRACK_X
        prism_x(P + f"TrackBand_{sx}", TRACK, TRACK_W, (x, 0, 0), m['track'], hull)
        prism_x(P + f"SidePlate_{sx}", _shrink(TRACK, 0.80), TRACK_W + 0.04, (x, 0, 0), m['olive2'], hull)
        face = x + sx * (TRACK_W / 2 + 0.035)
        for i, y in enumerate((-0.52, -0.18, 0.16, 0.50)):
            cyl(P + f"RoadWheel_{sx}_{i}", 0.13, 0.05, (face, y, 0.20), m['steel'], hull, axis='X', segments=10)
        cyl(P + f"Sprocket_{sx}", 0.17, 0.05, (face, -0.74, 0.46), m['steel'], hull, axis='X', segments=10)
        cyl(P + f"Idler_{sx}", 0.16, 0.05, (face, 0.78, 0.40), m['steel'], hull, axis='X', segments=10)
        side = []
        for i in range(len(path_points(TRACK, CLEAT_SPACING))):
            side.append(box(P + f"Cleat_{sx}_{i}", (TRACK_W + 0.05, 0.07, 0.035), (x, 0, 0), m['steel'], hull))
        cleats.append((x, side))
    T['cleats'] = cleats

    # Hull between the tracks, sloped front plate, flat-topped casemate
    box(P + "HullBox", (0.86, 1.86, 0.56), (0, 0.04, 0.50), m['olive'], hull)
    prism_x(P + "Glacis", [(-1.00, 0.30), (-1.00, 0.52), (-0.62, 0.86), (-0.30, 0.86), (-0.30, 0.30)],
            0.84, (0, 0, 0), m['olive'], hull)
    box(P + "Casemate", (1.06, 1.20, 0.26), (0, 0.22, 0.91), m['olive'], hull, taper=(0.94, 0.96))
    box(P + "EngineDeck", (0.70, 0.44, 0.05), (0, 0.56, 1.06), m['olive2'], hull)
    cyl(P + "Exhaust", 0.045, 0.34, (0.40, 0.70, 1.08), m['track'], hull, axis='Y', segments=8)
    box(P + "VisionSlit", (0.26, 0.03, 0.05), (0, -0.39, 0.94), m['track'], hull)

    # Rivet lines along the casemate and glacis edges
    pts = []
    for sx in (1, -1):
        for i in range(8):
            pts.append((sx * 0.535, -0.33 + i * 0.158, 0.84))
            pts.append((sx * 0.47, -0.30 + i * 0.15, 1.045))
    for i in range(6):
        pts.append((-0.40 + i * 0.16, -0.385, 0.84))
        pts.append((-0.40 + i * 0.16, 0.825, 0.84))
        pts.append((-0.36 + i * 0.144, -0.70, 0.80))
    studs(P + "Rivets", pts, 0.045, m['rivet'], hull)

    # Turret: eight-sided drum with a short gun
    turret = joint(P + "Turret", hull, (0, -0.02, 1.04))
    cyl(P + "Drum", 0.34, 0.30, (0, 0, 0.15), m['olive'], turret, segments=8, rot=(0, 0, 22.5))
    cyl(P + "Roof", 0.30, 0.05, (0, 0, 0.32), m['olive2'], turret, segments=8, rot=(0, 0, 22.5))
    cyl(P + "Hatch", 0.13, 0.05, (0, 0.08, 0.36), m['steel'], turret, segments=10)
    tr = []
    for i in range(8):
        a = math.radians(45 * i)
        tr.append((0.325 * math.cos(a), 0.325 * math.sin(a), 0.26))
    studs(P + "TurretRivets", tr, 0.045, m['rivet'], turret)
    box(P + "Mantlet", (0.26, 0.10, 0.20), (0, -0.33, 0.15), m['olive2'], turret)
    gun = joint(P + "Gun", turret, (0, -0.36, 0.15))
    cyl(P + "Barrel", 0.075, 0.80, (0, -0.40, 0), m['steel'], gun, axis='Y', segments=10)
    cyl(P + "Muzzle", 0.10, 0.10, (0, -0.80, 0), m['track'], gun, axis='Y', segments=10)
    T['turret'], T['gun'] = turret, gun

    # Muzzle flash (only shown on the firing frames); fixed to the turret, not the recoiling barrel
    flash = joint(P + "Flash", turret, (0, -1.24, 0.15))
    ball(P + "FlashCore", 0.13, (0, -0.02, 0), m['flash2'], flash, scale=(1.0, 1.5, 1.0), segments=10, rings=6)
    cyl(P + "FlashCone", 0.20, 0.42, (0, -0.20, 0), m['flash'], flash, axis='Y', segments=8, radius2=0.0,
        rot=(0, 0, 180))
    for i, ang in enumerate((0, 60, 120)):
        box(P + f"FlashSpike_{i}", (0.50, 0.05, 0.05), (0, 0.02, 0), m['flash'], flash, rot=(0, ang, 0))
    puff = ball(P + "Smoke", 0.16, (0, -1.30, 0.17), m['smoke'], turret, segments=10, rings=6)
    T['flash'], T['puff'] = flash, puff
    for obj in list(flash.children) + [puff]:
        obj.visible_shadow = False
        obj.visible_diffuse = False      # the flash glows but does not bleach the hull
        obj.visible_glossy = False
    return T


def _set_cleats(T, phase):
    """Slide the cleats along the track; phase 0..1 = one link."""
    for x, side in T['cleats']:
        # the top run travels forward, i.e. against the order of the outline
        pts = path_points(TRACK, CLEAT_SPACING, offset=(1.37 - phase) % 1.0)
        for obj, (y, z, ang) in zip(side, pts):
            obj.location = (x, y, z)
            set_rot(obj, x=ang)


def _show_flash(T, flash, puff):
    for obj in T['flash'].children:
        set_visible(obj, flash > 0)
    T['flash'].scale = (flash, flash, flash) if flash > 0 else (1, 1, 1)
    set_visible(T['puff'], puff > 0)
    if puff > 0:
        T['puff'].scale = (puff, puff, puff)
        T['puff'].location = (0, -1.26 - 0.14 * puff, 0.15 + 0.10 * puff)


def _pose_move(T, t):
    ph = 2 * math.pi * t
    _set_cleats(T, t)
    T['hull'].location = (0, 0, 0.008 + 0.008 * math.sin(2 * ph))
    set_rot(T['hull'], x=0.8 * math.sin(ph), y=0.5 * math.sin(2 * ph + 0.7))
    T['gun'].location = (0, -0.36, 0.15)
    _show_flash(T, 0, 0)


def _pose_attack(T, t):
    _set_cleats(T, 0.0)
    recoil = keyed(t, [(0.0, 0.0), (0.125, 0.20), (0.25, 0.16), (0.5, 0.08), (0.75, 0.03), (0.875, 0.01)])
    rock = keyed(t, [(0.0, 0.0), (0.125, -4.0), (0.25, -5.0), (0.375, -1.5), (0.5, 1.4), (0.625, -0.8),
                      (0.75, 0.5), (0.875, -0.2)])
    slide = keyed(t, [(0.0, 0.0), (0.125, 0.04), (0.25, 0.05), (0.5, 0.025), (0.75, 0.01), (0.875, 0.004)])
    T['gun'].location = (0, -0.36 + recoil, 0.15)
    T['hull'].location = (0, slide, 0.0)
    set_rot(T['hull'], x=rock)             # negative = nose lifts, hull rocks back

    frame = round(t * 8) % 8
    _show_flash(T, 1.0 if frame == 1 else 0, {2: 0.8, 3: 1.25}.get(frame, 0))


def build_tank():
    clear_prefix(P)
    m = _materials()
    root = joint(P + "Root")
    base = joint(P + "Scale", root)
    base.scale = (SCALE, SCALE, SCALE)
    T = _build(base, m)
    return UnitRig(root, {
        'move': Animation(8, lambda t: _pose_move(T, t)),
        'attack': Animation(8, lambda t: _pose_attack(T, t)),
    })
