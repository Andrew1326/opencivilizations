"""
Villager — unarmed civilian carrying a sack over the shoulder.

Blue work tunic with linen sleeves, brown trousers, wide straw hat (so the silhouette differs from the
soldiers at a glance), burlap sack on the back held by the right hand.

Animations:
  move — 8-frame walk loop
"""

from .unit_kit import (
    Animation, UnitRig, clear_prefix, mat, joint, box, cyl, ball, dome,
    set_rot, build_humanoid, ground_humanoid, pose_walk_legs,
)

P = "Villager"
SCALE = 1.07      # stands as tall as the archer in the sheet


def _materials():
    return {
        'skin':   mat(P + "Skin",   (0.66, 0.38, 0.23), 0.7),
        'top':    mat(P + "Tunic",  (0.16, 0.34, 0.50), 0.8),
        'sleeve': mat(P + "Sleeve", (0.60, 0.52, 0.36), 0.8),
        'bottom': mat(P + "Pants",  (0.36, 0.24, 0.13), 0.8),
        'boot':   mat(P + "Boot",   (0.20, 0.12, 0.06), 0.8),
        'belt':   mat(P + "Belt",   (0.28, 0.17, 0.08), 0.8),
        'straw':  mat(P + "Straw",  (0.72, 0.50, 0.12), 0.85),
        'band':   mat(P + "Band",   (0.45, 0.10, 0.06), 0.8),
        'sack':   mat(P + "Sack",   (0.50, 0.36, 0.18), 0.9),
        'rope':   mat(P + "Rope",   (0.25, 0.17, 0.08), 0.9),
    }


def _gear(J, m):
    # Straw hat: wide brim and a low crown
    cyl(P + "HatBrim", 0.40, 0.035, (0, 0, 0.36), m['straw'], J['head'], segments=16, radius2=0.34)
    dome(P + "HatCrown", 0.20, (0, 0, 0.36), m['straw'], J['head'], scale=(1.0, 1.0, 0.85))
    cyl(P + "HatBand", 0.205, 0.05, (0, 0, 0.40), m['band'], J['head'], segments=14)

    # Sack on the back, its neck pulled over the right shoulder
    sack = joint(P + "SackMount", J['spine'], (-0.10, 0.20, 0.44))
    ball(P + "Sack", 0.27, (0, 0.10, -0.26), m['sack'], sack, scale=(1.0, 0.8, 1.2))
    cyl(P + "SackNeck", 0.07, 0.30, (-0.10, -0.06, 0.04), m['sack'], sack, axis='Y',
        radius2=0.11, rot=(-25, 0, 0))
    cyl(P + "SackTie", 0.085, 0.05, (-0.10, -0.02, 0.02), m['rope'], sack, axis='Y', rot=(-25, 0, 0))
    J['sack'] = sack


def _pose_move(J, t):
    J['body'].location = (0, 0, 0.88)
    t = t + 1.0 / 16.0
    s, c = pose_walk_legs(J, t, stride=28, knee_lift=46)

    # bent a little under the load
    set_rot(J['spine'], x=9, z=4 * s)
    set_rot(J['head'], x=-5, z=-3 * s)

    # right hand grips the sack neck at the shoulder, left arm swings free
    set_rot(J['shoulder_r'], x=-62, y=4)
    set_rot(J['elbow_r'], x=-138)
    set_rot(J['shoulder_l'], x=24 * s, y=-5)
    set_rot(J['elbow_l'], x=-18 - 10 * s)

    # the sack sways with each step
    set_rot(J['sack'], x=-3 + 4 * c, y=3 * s)

    ground_humanoid(J)


def build_villager():
    clear_prefix(P)
    m = _materials()
    root = joint(P + "Root")
    J = build_humanoid(P, root, m, scale=SCALE)
    _gear(J, m)
    return UnitRig(root, {
        'move': Animation(8, lambda t: _pose_move(J, t)),
    })
