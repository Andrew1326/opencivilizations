"""
Catapult — wheeled wooden siege engine with a throwing arm and bucket.

A timber frame on four plank wheels, two braced uprights carrying a padded stop
beam, a throwing arm sprung from a rope skein, and a winch at the back. No crew:
at 128 px they only clutter the silhouette.

Animations:
  move   — 8-frame roll: wheels turn a quarter (they are 4-way symmetric, so
           the loop closes), frame bobs slightly
  attack — 10 frames: arm winched down, release, arm slams into the stop beam
           at vertical, rebounds and settles back
"""

import math

from .unit_kit import (
    Animation, UnitRig, clear_prefix, mat, joint, box, cyl, ball,
    set_rot, set_visible, keyed,
)

P = "Catapult"

WHEEL_R = 0.32
ARM_REST = 30.0     # arm angle above the horizontal, pointing backward


def _materials():
    return {
        'wood':  mat(P + "Wood",     (0.50, 0.31, 0.14), 0.8),
        'light': mat(P + "WoodLt",   (0.64, 0.45, 0.22), 0.8),
        'dark':  mat(P + "WoodDk",   (0.26, 0.15, 0.07), 0.85),
        'iron':  mat(P + "Iron",     (0.16, 0.16, 0.18), 0.5, metallic=0.5),
        'rope':  mat(P + "Rope",     (0.66, 0.54, 0.30), 0.9),
        'pad':   mat(P + "Pad",      (0.55, 0.12, 0.08), 0.85),
        'stone': mat(P + "Stone",    (0.50, 0.50, 0.48), 0.9),
    }


def _wheel(name, parent, loc, m, outer):
    """Plank wheel with an iron tyre and a cross brace, so its rotation reads."""
    w = joint(name, parent, loc)
    cyl(name + "Tyre", WHEEL_R, 0.10, (0, 0, 0), m['iron'], w, axis='X', segments=16)
    cyl(name + "Disc", WHEEL_R - 0.045, 0.12, (0, 0, 0), m['light'], w, axis='X', segments=16)
    face = outer * 0.065
    box(name + "BraceA", (0.03, 0.10, 2 * WHEEL_R - 0.10), (face, 0, 0), m['dark'], w)
    box(name + "BraceB", (0.03, 2 * WHEEL_R - 0.10, 0.10), (face, 0, 0), m['dark'], w)
    cyl(name + "Hub", 0.075, 0.20, (outer * 0.02, 0, 0), m['iron'], w, axis='X', segments=10)
    return w


def _build(root, m):
    C = {}
    chassis = joint(P + "Chassis", root)
    C['chassis'] = chassis

    # Frame
    for sx in (1, -1):
        box(P + f"Rail_{sx}", (0.15, 2.00, 0.16), (sx * 0.40, 0.0, 0.46), m['wood'], chassis)
    for i, y in enumerate((-0.90, -0.12, 0.90)):
        box(P + f"Cross_{i}", (0.95, 0.16, 0.15), (0, y, 0.46), m['dark'], chassis)
    box(P + "Deck", (0.66, 0.70, 0.05), (0, 0.40, 0.50), m['light'], chassis)

    # Axles and wheels
    wheels = []
    for i, y in enumerate((-0.62, 0.62)):
        cyl(P + f"Axle_{i}", 0.05, 1.26, (0, y, WHEEL_R), m['iron'], chassis, axis='X', segments=8)
        for sx in (1, -1):
            wheels.append(_wheel(P + f"Wheel_{i}_{sx}", chassis, (sx * 0.60, y, WHEEL_R), m, sx))
    C['wheels'] = wheels

    # Uprights, braces and the padded stop beam
    for sx in (1, -1):
        box(P + f"Post_{sx}", (0.14, 0.16, 1.16), (sx * 0.40, -0.30, 1.08), m['wood'], chassis)
        box(P + f"Brace_{sx}", (0.10, 0.12, 1.30), (sx * 0.40, 0.20, 0.98), m['dark'], chassis, rot=(-48, 0, 0))
    box(P + "StopBeam", (1.00, 0.17, 0.18), (0, -0.30, 1.62), m['wood'], chassis)
    box(P + "StopPad", (0.36, 0.07, 0.20), (0, -0.19, 1.62), m['pad'], chassis)

    # Rope skein the arm is sprung from, and the winch at the back
    cyl(P + "Skein", 0.11, 0.86, (0, -0.12, 0.58), m['rope'], chassis, axis='X', segments=10)
    cyl(P + "Winch", 0.075, 0.90, (0, 0.84, 0.66), m['rope'], chassis, axis='X', segments=10)
    for sx in (1, -1):
        box(P + f"WinchPost_{sx}", (0.10, 0.12, 0.30), (sx * 0.40, 0.84, 0.64), m['dark'], chassis)
        box(P + f"WinchBar_{sx}", (0.04, 0.05, 0.36), (sx * 0.50, 0.84, 0.66), m['iron'], chassis, rot=(35, 0, 0))

    # Throwing arm. Local +Z runs along the arm; the cup sits on the local -Y
    # face, so it opens upward when the arm lies back and forward at vertical.
    arm = joint(P + "Arm", chassis, (0, -0.12, 0.58))
    box(P + "Beam", (0.11, 0.12, 1.50), (0, 0, 0.62), m['light'], arm, taper=(0.8, 0.8))
    box(P + "ArmBand", (0.14, 0.15, 0.08), (0, 0, 0.30), m['iron'], arm)
    cyl(P + "Cup", 0.20, 0.13, (0, -0.10, 1.30), m['iron'], arm, axis='Y', segments=12)
    cyl(P + "CupIn", 0.16, 0.14, (0, -0.105, 1.30), m['dark'], arm, axis='Y', segments=12)
    stone = ball(P + "Stone", 0.15, (0, -0.19, 1.30), m['stone'], arm, segments=10, rings=6)
    C['arm'], C['stone'] = arm, stone
    return C


def _set_arm(C, angle):
    # angle above the horizontal → the arm leans back from vertical by (90 - angle)
    set_rot(C['arm'], x=-(90.0 - angle))


def _pose_move(C, t):
    ph = 2 * math.pi * t
    for w in C['wheels']:
        set_rot(w, x=90.0 * t)                  # top of the wheel travels forward
    C['chassis'].location = (0, 0, 0.012 + 0.012 * math.sin(2 * ph))
    set_rot(C['chassis'], x=0.9 * math.sin(ph), y=0.7 * math.sin(ph + 1.0))
    _set_arm(C, ARM_REST + 2.5 * math.sin(2 * ph + 0.8))
    set_visible(C['stone'], True)


def _pose_attack(C, t):
    for w in C['wheels']:
        set_rot(w)
    # frames:      0     1     2    3    4    5    6    7    8    9
    angle = keyed(t, [(0.0, ARM_REST), (0.1, 19), (0.2, 9), (0.3, 6), (0.4, 52), (0.5, 91),
                      (0.6, 76), (0.7, 88), (0.8, 62), (0.9, 42)], ease=False)
    _set_arm(C, angle)
    # the stone leaves as the arm hits the stop beam; a new one is loaded at the end
    set_visible(C['stone'], t < 0.45 or t > 0.85)

    # the frame squats while the arm is winched down and kicks when the arm lands
    pitch = keyed(t, [(0.0, 0), (0.3, -1.2), (0.4, -0.5), (0.5, 4.5), (0.6, -1.5), (0.7, 0.8), (0.8, 0)])
    hop = keyed(t, [(0.0, 0), (0.4, 0), (0.5, 0.04), (0.6, 0.0)])
    C['chassis'].location = (0, 0, hop)
    set_rot(C['chassis'], x=pitch)


def build_catapult():
    clear_prefix(P)
    m = _materials()
    root = joint(P + "Root")
    C = _build(root, m)
    return UnitRig(root, {
        'move': Animation(8, lambda t: _pose_move(C, t)),
        'attack': Animation(10, lambda t: _pose_attack(C, t)),
    })
