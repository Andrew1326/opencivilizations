"""
Cavalry — rider with a lance on a blocky four-legged horse.

Chestnut horse with dark mane and tail, red saddle blanket, rider in a red
tunic and steel cap, lance with a small red pennant.

The whole unit is scaled down a little (SCALE) so horse, rider and lance fit a
128 px cell with margin; it still reads clearly bigger than infantry.

Animations:
  move   — 8-frame gallop loop
  attack — 8-frame lance thrust while the horse rears slightly
"""

import math

from .unit_kit import (
    Animation, UnitRig, clear_prefix, mat, joint, box, cyl, dome,
    set_rot, keyed, world_min_z, build_humanoid,
)

P = "Cavalry"
SCALE = 0.80


def _materials():
    return {
        'coat':   mat(P + "Coat",   (0.42, 0.21, 0.09), 0.75),
        'dark':   mat(P + "Mane",   (0.07, 0.05, 0.04), 0.85),
        'hoof':   mat(P + "Hoof",   (0.10, 0.08, 0.07), 0.7),
        'sock':   mat(P + "Sock",   (0.70, 0.64, 0.55), 0.8),
        'saddle': mat(P + "Saddle", (0.25, 0.14, 0.06), 0.7),
        'cloth':  mat(P + "Cloth",  (0.72, 0.07, 0.05), 0.8),
        'skin':   mat(P + "Skin",   (0.66, 0.38, 0.23), 0.7),
        'top':    mat(P + "Tunic",  (0.72, 0.07, 0.05), 0.75),
        'bottom': mat(P + "Pants",  (0.30, 0.24, 0.17), 0.8),
        'boot':   mat(P + "Boot",   (0.16, 0.10, 0.05), 0.8),
        'belt':   mat(P + "Belt",   (0.30, 0.18, 0.08), 0.8),
        'steel':  mat(P + "Steel",  (0.50, 0.53, 0.58), 0.45, metallic=0.6),
        'wood':   mat(P + "Wood",   (0.55, 0.38, 0.18), 0.75),
    }


# Leg rest geometry: (hip y, hip z, upper length, lower length)
FRONT = dict(y=-0.50, z=0.98, upper=0.46, lower=0.44)
HIND = dict(y=0.52, z=1.00, upper=0.48, lower=0.44)


def _build_horse(parent, m):
    H = {}
    # 'rear' pivots on the hind hooves (used for rearing); 'trunk' carries the bob and pitch
    rear = joint(P + "RearPivot", parent, (0, HIND['y'], 0))
    trunk = joint(P + "Trunk", rear, (0, -HIND['y'], 0))
    H['rear'], H['trunk'] = rear, trunk

    # Barrel: chest, belly, rump
    box(P + "Belly", (0.46, 1.00, 0.46), (0, 0.02, 1.14), m['coat'], trunk)
    box(P + "Chest", (0.52, 0.46, 0.56), (0, -0.46, 1.16), m['coat'], trunk, taper=(0.9, 1.0))
    box(P + "Rump", (0.54, 0.50, 0.56), (0, 0.50, 1.16), m['coat'], trunk, taper=(0.88, 0.9))

    # Neck and head
    neck = joint(P + "Neck", trunk, (0, -0.60, 1.24))
    box(P + "NeckBlock", (0.24, 0.36, 0.74), (0, 0.0, 0.28), m['coat'], neck, taper=(0.85, 0.7))
    box(P + "Mane", (0.07, 0.12, 0.70), (0, 0.20, 0.30), m['dark'], neck)
    head = joint(P + "Head", neck, (0, 0.0, 0.62))
    box(P + "Skull", (0.22, 0.30, 0.26), (0, -0.06, 0.02), m['coat'], head)
    box(P + "Muzzle", (0.17, 0.30, 0.19), (0, -0.33, -0.02), m['coat'], head, taper=(1.0, 1.0))
    box(P + "Nose", (0.175, 0.07, 0.195), (0, -0.46, -0.02), m['dark'], head)
    box(P + "Forelock", (0.09, 0.14, 0.06), (0, -0.05, 0.17), m['dark'], head)
    for sx in (1, -1):
        box(P + f"Ear_{sx}", (0.06, 0.05, 0.13), (sx * 0.08, 0.06, 0.19), m['coat'], head)
    H['neck'], H['head'] = neck, head

    # Tail
    tail = joint(P + "Tail", trunk, (0, 0.74, 1.36))
    box(P + "TailHair", (0.11, 0.12, 0.66), (0, 0.0, -0.30), m['dark'], tail, taper=(1.0, 1.0))
    H['tail'] = tail

    # Saddle and blanket
    box(P + "Blanket", (0.50, 0.56, 0.30), (0, 0.04, 1.26), m['cloth'], trunk)
    box(P + "Saddle", (0.36, 0.44, 0.07), (0, 0.04, 1.44), m['saddle'], trunk)
    box(P + "Cantle", (0.34, 0.07, 0.13), (0, 0.26, 1.49), m['saddle'], trunk)

    # Legs
    hooves = []
    for group, cfg in (('f', FRONT), ('h', HIND)):
        for side, sx in (('l', 1), ('r', -1)):
            hip = joint(P + f"Leg_{group}{side}", trunk, (sx * 0.17, cfg['y'], cfg['z']))
            up = cfg['upper']
            box(P + f"Upper_{group}{side}", (0.16, 0.22 if group == 'h' else 0.18, up + 0.10),
                (0, 0, -up / 2 + 0.02), m['coat'], hip)
            knee = joint(P + f"Knee_{group}{side}", hip, (0, 0, -up))
            lo = cfg['lower']
            box(P + f"Lower_{group}{side}", (0.11, 0.12, lo), (0, 0, -lo / 2), m['coat'], knee)
            box(P + f"Sock_{group}{side}", (0.115, 0.125, 0.14), (0, 0, -lo + 0.10), m['sock'], knee)
            hoof = box(P + f"Hoof_{group}{side}", (0.14, 0.17, 0.10), (0, -0.015, -lo - 0.03), m['hoof'], knee)
            hooves.append(hoof)
            H[f'hip_{group}{side}'] = hip
            H[f'knee_{group}{side}'] = knee
    H['hooves'] = hooves
    return H


def _build_rider(H, m):
    seat = joint(P + "Seat", H['trunk'], (0, 0.04, 1.48))
    J = build_humanoid(P + "Rider", seat, m, scale=0.90)
    J['seat'] = seat

    dome(P + "Helmet", 0.225, (0, 0, 0.27), m['steel'], J['head'], scale=(1.0, 1.0, 1.1), cut=0.2)
    cyl(P + "HelmetRim", 0.24, 0.04, (0, 0, 0.32), m['steel'], J['head'], segments=14)

    # Lance in the right fist; along local -Y
    lance = joint(P + "LanceMount", J['hand_r'], (0, 0, 0))
    cyl(P + "Shaft", 0.04, 1.80, (0, -0.05, 0), m['wood'], lance, axis='Y', segments=8)
    cyl(P + "LanceHead", 0.075, 0.26, (0, -1.07, 0), m['steel'], lance, axis='Y', segments=8, radius2=0.0)
    box(P + "Pennant", (0.025, 0.30, 0.20), (0, -0.76, 0.13), m['cloth'], lance)
    J['lance'] = lance
    return J


def _sit(J, lean=0.0, twist=0.0):
    """Rider astride the saddle."""
    J['body'].location = (0, 0, 0.14)
    set_rot(J['body'])
    set_rot(J['spine'], x=lean, z=twist)
    set_rot(J['head'], x=-0.6 * lean, z=-0.5 * twist)
    for side, sz in (('l', 1), ('r', -1)):
        set_rot(J[f'hip_{side}'], x=-62, z=sz * 30)
        set_rot(J[f'knee_{side}'], x=70)
    # rein hand
    set_rot(J['shoulder_l'], x=-35, y=-6)
    set_rot(J['elbow_l'], x=-65, z=-20)


def _hold_lance(J, shoulder, elbow, pitch, out=8.0):
    """Pose the lance arm; `pitch` is the lance angle above the horizontal, in the rider's frame."""
    set_rot(J['shoulder_r'], x=-shoulder, y=out)
    set_rot(J['elbow_r'], x=-elbow)
    # arm rotations so far total -(shoulder + elbow) about X; the lance should end up at -pitch
    set_rot(J['lance'], x=-pitch + shoulder + elbow)


def _leg(H, key, swing, bend):
    """swing: forward angle of the upper leg; bend: fold of the lower leg (front legs fold back, hind forward)."""
    set_rot(H[f'hip_{key}'], x=-swing)
    set_rot(H[f'knee_{key}'], x=bend if key[0] == 'f' else -bend)


def _settle(H, clearance=0.0):
    """Put the lowest hoof `clearance` above the ground."""
    H['trunk'].location.z = 0
    low = world_min_z(H['hooves'])
    H['trunk'].location.z = (clearance - low) / SCALE


def _pose_move(H, J, t):
    set_rot(H['rear'])
    ph = 2 * math.pi * t

    def reach(offset):
        return math.sin(ph + offset), math.cos(ph + offset)

    # Front pair reaches forward while the hind pair pushes back, then they gather under the body.
    for key, offset in (('fl', 0.0), ('fr', 0.45)):
        s, c = reach(offset)
        _leg(H, key, 8 + 44 * s, 8 + 62 * max(0.0, c) ** 1.2)
    for key, offset in (('hl', math.pi + 0.2), ('hr', math.pi + 0.65)):
        s, c = reach(offset)
        # hind legs: upper leg angled back at rest, hock folds forward when gathering
        _leg(H, key, -10 + 40 * s, -22 + 50 * max(0.0, c) ** 1.2)

    s, c = math.sin(ph), math.cos(ph)
    set_rot(H['trunk'], x=4.5 * math.sin(ph - 0.6))
    set_rot(H['neck'], x=34 + 7 * math.sin(ph - 1.2))
    set_rot(H['head'], x=22 - 5 * math.sin(ph - 1.2))
    set_rot(H['tail'], x=52 + 14 * math.sin(ph + 0.8))

    # a short moment of suspension when the legs are gathered
    _settle(H, clearance=0.07 * max(0.0, -s) ** 2)

    _sit(J, lean=14 + 4 * math.sin(ph - 0.6), twist=0)
    J['body'].location.z = 0.14 + 0.03 * max(0.0, math.cos(ph - 0.6))
    _hold_lance(J, shoulder=18, elbow=72, pitch=32 + 3 * math.sin(ph))


def _pose_attack(H, J, t):
    K = lambda *v: keyed(t, list(zip((0.0, 0.25, 0.45, 0.6, 0.8), v)))

    rear = K(0, 15, 19, 10, 2)                      # horse rises on its hind legs
    set_rot(H['rear'], x=-rear)
    set_rot(H['trunk'])
    # hind legs stay planted under the rising body
    _leg(H, 'hl', -10 - rear * 0.9, -22 - rear * 0.5)
    _leg(H, 'hr', -6 - rear * 0.9, -22 - rear * 0.5)
    # front legs paw the air
    paw = K(0, 1, 1, 0.6, 0.1)
    _leg(H, 'fl', 8 + 42 * paw, 8 + 78 * paw)
    _leg(H, 'fr', 8 + 24 * paw, 8 + 52 * paw)
    set_rot(H['neck'], x=34 + K(0, -14, -10, -4, 0))
    set_rot(H['head'], x=22 + K(0, 10, 14, 6, 0))
    set_rot(H['tail'], x=30 + K(0, 20, 28, 12, 0))
    _settle(H)

    # rider leans in against the rear and drives the lance forward
    thrust = K(0, -0.25, 1.0, 0.85, 0.2)
    _sit(J, lean=10 + rear * 0.9 + 12 * thrust, twist=-10 * thrust)
    _hold_lance(J, shoulder=18 + 52 * thrust, elbow=72 - 60 * max(thrust, -0.2),
                pitch=18 - rear - 16 * max(thrust, 0.0))


def build_cavalry():
    clear_prefix(P)
    m = _materials()
    root = joint(P + "Root")
    base = joint(P + "Scale", root)
    base.scale = (SCALE, SCALE, SCALE)
    H = _build_horse(base, m)
    J = _build_rider(H, m)
    return UnitRig(root, {
        'move': Animation(8, lambda t: _pose_move(H, J, t)),
        'attack': Animation(8, lambda t: _pose_attack(H, J, t)),
    })
