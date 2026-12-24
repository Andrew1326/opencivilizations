"""
Warrior — foot soldier with a round shield and a short sword.

Red tunic (team colour), plain steel cap with a nose bar, wooden shield with a
steel rim and boss on the left arm, short sword in the right hand.

Animations:
  move   — 8-frame walk loop
  attack — 8-frame overhead slash: wind-up, strike, recover
"""

from .unit_kit import (
    Animation, UnitRig, clear_prefix, mat, joint, box, cyl, dome,
    set_rot, keyed, build_humanoid, ground_humanoid, pose_walk_legs,
)

P = "Warrior"
SCALE = 1.07      # stands as tall as the archer in the sheet


def _materials():
    return {
        'skin':   mat(P + "Skin",   (0.66, 0.38, 0.23), 0.7),
        'top':    mat(P + "Tunic",  (0.72, 0.07, 0.05), 0.75),
        'bottom': mat(P + "Pants",  (0.34, 0.26, 0.17), 0.8),
        'boot':   mat(P + "Boot",   (0.20, 0.12, 0.06), 0.8),
        'belt':   mat(P + "Belt",   (0.30, 0.18, 0.08), 0.8),
        'steel':  mat(P + "Steel",  (0.50, 0.53, 0.58), 0.45, metallic=0.6),
        'wood':   mat(P + "Wood",   (0.50, 0.32, 0.15), 0.75),
        'paint':  mat(P + "Paint",  (0.85, 0.78, 0.60), 0.7),
    }


def _gear(J, m):
    # Steel cap with a nose bar
    dome(P + "Helmet", 0.225, (0, 0, 0.27), m['steel'], J['head'], scale=(1.0, 1.0, 1.1), cut=0.2)
    cyl(P + "HelmetRim", 0.24, 0.04, (0, 0, 0.32), m['steel'], J['head'], segments=14)
    box(P + "NoseBar", (0.05, 0.03, 0.13), (0, -0.21, 0.26), m['steel'], J['head'])

    # Shoulder pieces sit tight on the arms so they never float
    for side in ('l', 'r'):
        box(P + f"Pauldron_{side}", (0.20, 0.21, 0.10), (0, 0, 0.03), m['belt'], J[f'shoulder_{side}'])

    # Round shield strapped to the left forearm, face turned outward
    shield = joint(P + "ShieldMount", J['elbow_l'], (0.10, 0.0, -0.16))
    cyl(P + "ShieldRim", 0.36, 0.05, (0, 0, 0), m['steel'], shield, axis='X', segments=18)
    cyl(P + "ShieldFace", 0.31, 0.07, (0.005, 0, 0), m['wood'], shield, axis='X', segments=18)
    cyl(P + "ShieldRing", 0.19, 0.08, (0.008, 0, 0), m['paint'], shield, axis='X', segments=16)
    cyl(P + "ShieldInner", 0.14, 0.085, (0.010, 0, 0), m['top'], shield, axis='X', segments=16)
    dome(P + "ShieldBoss", 0.085, (0.04, 0, 0), m['steel'], shield, rot=(0, 90, 0))
    J['shield'] = shield

    # Short sword in the right fist: with the arm hanging it points forward
    sword = joint(P + "SwordMount", J['hand_r'], (0, 0, 0))
    box(P + "Grip", (0.05, 0.22, 0.05), (0, -0.02, 0), m['belt'], sword)
    box(P + "Guard", (0.22, 0.045, 0.07), (0, -0.14, 0), m['steel'], sword)
    box(P + "Blade", (0.10, 0.50, 0.04), (0, -0.41, 0), m['steel'], sword, taper=(1.0, 1.0))
    box(P + "Tip", (0.06, 0.08, 0.04), (0, -0.70, 0), m['steel'], sword)
    cyl(P + "Pommel", 0.045, 0.05, (0, 0.11, 0), m['steel'], sword, axis='Y', segments=8)
    J['sword'] = sword


def _reset(J):
    J['body'].location = (0, 0, 0.88)
    set_rot(J['body'])
    set_rot(J['spine'])
    set_rot(J['head'])


def _pose_move(J, t):
    _reset(J)
    t = t + 1.0 / 16.0          # no frame lands on the legs-together pose
    s, c = pose_walk_legs(J, t, stride=30, knee_lift=50)

    set_rot(J['spine'], x=4, z=5 * s)
    set_rot(J['head'], z=-3 * s)

    # Shield arm: held up in front, moves only a little
    set_rot(J['shoulder_l'], x=-22 - 5 * s, y=-10)
    set_rot(J['elbow_l'], x=-70, z=-25)
    # Sword arm swings against the left leg, blade carried forward and up
    set_rot(J['shoulder_r'], x=-8 - 20 * s, y=6)
    set_rot(J['elbow_r'], x=-55 + 8 * s)
    set_rot(J['sword'], x=25)

    ground_humanoid(J)


def _pose_attack(J, t):
    _reset(J)

    # key times: 0 guard · .25 wound up · .5 blade down · .625 follow-through · .74 back on guard
    K = lambda *v: keyed(t, list(zip((0.0, 0.25, 0.375, 0.5, 0.625, 0.74), v)))

    twist = K(0, -28, -8, 26, 30, 10)
    lean = K(4, -10, 4, 20, 22, 8)
    set_rot(J['spine'], x=lean, z=twist)
    set_rot(J['head'], z=-0.5 * twist)
    set_rot(J['body'], z=0.3 * twist)

    # Sword arm: raised high behind the head, then chopped down in front
    set_rot(J['shoulder_r'], x=-K(40, 125, 85, 45, 22, 35), y=K(8, 25, 15, -10, -18, 0))
    set_rot(J['elbow_r'], x=-K(70, 75, 25, 5, 8, 55))
    # wrist: the blade lines up with the arm as the cut lands
    set_rot(J['sword'], x=K(30, 50, 40, 58, 58, 35))

    # Shield arm: forward in guard, pulled across the body during the cut
    set_rot(J['shoulder_l'], x=-K(30, 45, 35, 10, 5, 25), y=-K(10, 18, 12, 6, 6, 10))
    set_rot(J['elbow_l'], x=-K(75, 80, 70, 60, 60, 72), z=-25)

    # Legs: left foot leads, lunge on the strike
    set_rot(J['hip_l'], x=-K(14, 8, 18, 34, 34, 20))
    set_rot(J['knee_l'], x=K(12, 8, 20, 40, 40, 20))
    set_rot(J['hip_r'], x=K(14, 16, 18, 30, 30, 18))
    set_rot(J['knee_r'], x=K(12, 22, 14, 6, 6, 12))

    ground_humanoid(J)


def build_warrior():
    clear_prefix(P)
    m = _materials()
    root = joint(P + "Root")
    J = build_humanoid(P, root, m, scale=SCALE)
    _gear(J, m)
    return UnitRig(root, {
        'move': Animation(8, lambda t: _pose_move(J, t)),
        'attack': Animation(8, lambda t: _pose_attack(J, t)),
    })
