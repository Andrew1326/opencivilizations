"""
Bomber — single-engine propeller biplane, in flight.

Olive fuselage, sand-coloured wings joined by struts, red tail and wing tips,
radial engine with a spinning propeller, fixed undercarriage, one bomb slung
under the fuselage.

The aircraft flies ALTITUDE above the ground point. Its shadow is the real
shadow on the ground plane: it lands below the aircraft, pushed a little to the
side by the sun, which is what makes the sprite read as airborne.

Animations:
  move   — 8 frames: propeller spin, gentle bank and bob
  attack — 8 frames: the same flight while the bomb lets go and falls to the
           ground point (gone on the last frame — that is where the blast goes)
"""

import math

from .unit_kit import (
    Animation, UnitRig, clear_prefix, mat, joint, box, cyl, ball,
    set_rot, set_visible, keyed,
)

P = "Bomber"
ALTITUDE = 1.20
BOMB_REST = (0.0, -0.05, -0.40)     # under the fuselage, in the aircraft's frame


def _materials():
    return {
        'body':   mat(P + "Body",   (0.26, 0.32, 0.13), 0.7),
        'wing':   mat(P + "Wing",   (0.62, 0.50, 0.24), 0.8),
        'red':    mat(P + "Red",    (0.70, 0.07, 0.05), 0.75),
        'steel':  mat(P + "Steel",  (0.32, 0.33, 0.35), 0.45, metallic=0.6),
        'dark':   mat(P + "Dark",   (0.07, 0.07, 0.08), 0.7),
        'wood':   mat(P + "Wood",   (0.36, 0.22, 0.10), 0.7),
        'skin':   mat(P + "Skin",   (0.66, 0.38, 0.23), 0.7),
        'cap':    mat(P + "Cap",    (0.25, 0.14, 0.06), 0.8),
        'bomb':   mat(P + "Bomb",   (0.30, 0.32, 0.36), 0.5, metallic=0.3),
        'disc':   mat(P + "PropDisc", (0.55, 0.50, 0.42), 0.9, alpha=0.22),
        'blade':  mat(P + "PropBlade", (0.20, 0.13, 0.06), 0.8, alpha=0.6),
    }


def _build(root, m):
    A = {}
    plane = joint(P + "Plane", root, (0, 0, ALTITUDE))
    A['plane'] = plane

    # Fuselage: deep front section tapering to the tail
    box(P + "Nose", (0.34, 0.62, 0.36), (0, -0.42, 0.0), m['body'], plane)
    box(P + "Mid", (0.32, 0.50, 0.34), (0, 0.10, 0.0), m['body'], plane)
    box(P + "Rear", (0.24, 0.62, 0.24), (0, 0.62, 0.03), m['body'], plane, rot=(-4, 0, 0))
    box(P + "Cockpit", (0.20, 0.24, 0.05), (0, 0.10, 0.165), m['dark'], plane)
    ball(P + "PilotHead", 0.095, (0, 0.13, 0.25), m['skin'], plane, segments=10, rings=6)
    ball(P + "PilotCap", 0.10, (0, 0.145, 0.265), m['cap'], plane, segments=10, rings=6)
    box(P + "Windscreen", (0.20, 0.03, 0.10), (0, -0.04, 0.21), m['steel'], plane, rot=(-25, 0, 0))

    # Engine and propeller
    cyl(P + "Cowl", 0.19, 0.16, (0, -0.80, 0.0), m['steel'], plane, axis='Y', segments=12)
    cyl(P + "Spinner", 0.07, 0.12, (0, -0.93, 0.0), m['dark'], plane, axis='Y', segments=8, radius2=0.02)
    prop = joint(P + "Prop", plane, (0, -0.92, 0.0))
    cyl(P + "PropDisc", 0.36, 0.012, (0, 0, 0), m['disc'], prop, axis='Y', segments=20)
    box(P + "PropBlade", (0.72, 0.02, 0.08), (0, -0.005, 0), m['blade'], prop)
    A['prop'] = prop

    # Wings: upper is wider and set forward, joined to the lower by struts
    box(P + "LowerWing", (1.80, 0.42, 0.05), (0, -0.20, -0.15), m['wing'], plane)
    box(P + "UpperWing", (2.00, 0.46, 0.05), (0, -0.32, 0.40), m['wing'], plane)
    for sx in (1, -1):
        box(P + f"TipUp_{sx}", (0.20, 0.47, 0.055), (sx * 0.91, -0.32, 0.40), m['red'], plane)
        box(P + f"TipLow_{sx}", (0.18, 0.43, 0.055), (sx * 0.82, -0.20, -0.15), m['red'], plane)
        for j, y in enumerate((-0.42, -0.10)):
            box(P + f"Strut_{sx}_{j}", (0.035, 0.04, 0.56), (sx * 0.62, y - 0.04, 0.125), m['wood'], plane,
                rot=(12, 0, 0))
        box(P + f"Cabane_{sx}", (0.03, 0.04, 0.26), (sx * 0.14, -0.30, 0.28), m['wood'], plane)

    # Tail
    box(P + "Stabiliser", (0.80, 0.28, 0.04), (0, 0.84, 0.10), m['wing'], plane)
    box(P + "Fin", (0.04, 0.30, 0.30), (0, 0.84, 0.26), m['red'], plane, taper=(1.0, 0.6))

    # Fixed undercarriage
    for sx in (1, -1):
        box(P + f"GearLeg_{sx}", (0.04, 0.05, 0.30), (sx * 0.20, -0.40, -0.30), m['steel'], plane, rot=(0, sx * -22, 0))
        cyl(P + f"GearWheel_{sx}", 0.11, 0.06, (sx * 0.27, -0.40, -0.44), m['dark'], plane, axis='X', segments=10)
    cyl(P + "GearAxle", 0.02, 0.54, (0, -0.40, -0.44), m['steel'], plane, axis='X', segments=6)
    box(P + "TailSkid", (0.03, 0.14, 0.03), (0, 0.84, -0.13), m['steel'], plane, rot=(30, 0, 0))

    # Bomb — hangs off the root so it can fall away without banking with the aircraft
    bomb = joint(P + "Bomb", root, (0, 0, 0))
    cyl(P + "BombBody", 0.105, 0.34, (0, 0, 0), m['bomb'], bomb, axis='Y', segments=10)
    cyl(P + "BombNose", 0.105, 0.16, (0, -0.25, 0), m['bomb'], bomb, axis='Y', segments=10, radius2=0.03,
        rot=(0, 0, 180))
    cyl(P + "BombBand", 0.11, 0.07, (0, -0.08, 0), m['red'], bomb, axis='Y', segments=10)
    box(P + "BombFinA", (0.26, 0.12, 0.03), (0, 0.22, 0), m['dark'], bomb)
    box(P + "BombFinB", (0.03, 0.12, 0.26), (0, 0.22, 0), m['dark'], bomb)
    A['bomb'] = bomb
    return A


def _fly(A, t):
    """Shared flight motion. Returns the aircraft's height offset."""
    ph = 2 * math.pi * t
    bob = 0.045 * math.sin(ph)
    A['plane'].location = (0, 0, ALTITUDE + bob)
    set_rot(A['plane'], x=1.5 * math.sin(ph + 1.2), y=6.0 * math.sin(ph + 0.5))
    # 3/16 of a turn per frame: the two-blade propeller never repeats within the loop
    set_rot(A['prop'], y=360.0 * (t * 1.5 + 0.06))
    return bob


def _carry_bomb(A, bob):
    set_visible_tree(A['bomb'], True)
    A['bomb'].location = (BOMB_REST[0], BOMB_REST[1], ALTITUDE + bob + BOMB_REST[2])
    set_rot(A['bomb'])


def set_visible_tree(obj, visible):
    for child in obj.children:
        set_visible(child, visible)


def _pose_move(A, t):
    bob = _fly(A, t)
    _carry_bomb(A, bob)


def _pose_attack(A, t):
    bob = _fly(A, t)
    release, impact = 0.20, 0.82
    if t < release:
        _carry_bomb(A, bob)
        return
    if t > impact:
        set_visible_tree(A['bomb'], False)
        return
    set_visible_tree(A['bomb'], True)
    u = (t - release) / (impact - release)          # 0 → 1 over the fall
    start = ALTITUDE + BOMB_REST[2]
    z = start - (start - 0.10) * u * u              # accelerating
    A['bomb'].location = (0, BOMB_REST[1] + 0.10 * u, z)
    set_rot(A['bomb'], x=70 * u)                    # nose swings down


def build_bomber():
    clear_prefix(P)
    m = _materials()
    root = joint(P + "Root")
    A = _build(root, m)
    return UnitRig(root, {
        'move': Animation(8, lambda t: _pose_move(A, t)),
        'attack': Animation(8, lambda t: _pose_attack(A, t)),
    })
