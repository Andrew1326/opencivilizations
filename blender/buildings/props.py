"""
Map props — trees, rocks, resource pickups, rubble, a construction site and a
tintable flag. Rendered with the same camera and lighting as the buildings.

Each builder has the building signature builder(materials, age=...), so they
are registered in render_building.py next to the buildings and rendered with:

  blender --background --python blender/render_building.py -- \
      --age medieval --building tree_a --no-ground --no-shadow \
      --output client/public/assets/props/tree_a.png

(or all at once with blender/render_props.py).
"""

import math
import random

import sys
import os
sys.path.insert(0, os.path.join(os.path.dirname(__file__), '..'))

from mathutils import Matrix

from lib.geometry import bmesh_box, bmesh_cone
from lib.materials import mat_pbr, mat_wood
from lib.parts import box, cyl, bar, beam, blob, dome, pydata, mat_plain


def _leaf_mats():
    return (mat_pbr("LeafMid", (0.15, 0.40, 0.07), roughness=0.85),
            mat_pbr("LeafLight", (0.26, 0.52, 0.10), roughness=0.85),
            mat_pbr("LeafDark", (0.07, 0.25, 0.06), roughness=0.9))


def _rock_mats():
    return (mat_pbr("RockMid", (0.38, 0.36, 0.33), roughness=0.9),
            mat_pbr("RockLight", (0.52, 0.50, 0.46), roughness=0.9),
            mat_pbr("RockDark", (0.24, 0.23, 0.22), roughness=0.95))


def _trunk(name, x, y, h, r, bark):
    cyl(f"{name}_Flare", r * 1.7, 0.16, (x, y, 0), bark, segs=8, r_top=r * 1.05, smooth=False)
    cyl(f"{name}_Trunk", r * 1.05, h, (x, y, 0.12), bark, segs=8, r_top=r * 0.7, smooth=False)


def _grass_tufts(spots, mat, seed=0):
    rng = random.Random(seed)
    for i, (x, y) in enumerate(spots):
        for k in range(4):
            a = rng.uniform(0, 2 * math.pi)
            d = rng.uniform(0.02, 0.07)
            bmesh_cone(f"Tuft_{i}_{k}", 0.03, rng.uniform(0.12, 0.22), 4, (x + d * math.cos(a), y + d * math.sin(a), 0), mat, smooth=False)


# ------------------------------------------------------------
# Trees and rocks
# ------------------------------------------------------------

def build_tree_a(materials, age='medieval'):
    """Round broadleaf tree."""
    mid, light, dark = _leaf_mats()
    bark = mat_wood("Bark", (0.30, 0.19, 0.10))
    _trunk("TreeA", 0, 0, 1.25, 0.17, bark)
    bar("TreeA_Branch1", (0, 0, 1.0), (0.42, -0.30, 1.55), 0.09, bark)
    bar("TreeA_Branch2", (0, 0, 1.05), (-0.36, 0.34, 1.60), 0.09, bark)
    blob("CanopyCore", 0.95, (0, 0, 2.15), mid, seed=1, noise=0.16)
    blob("CanopyR", 0.68, (0.62, -0.42, 1.85), dark, seed=2, noise=0.18)
    blob("CanopyL", 0.66, (-0.55, 0.50, 1.95), dark, seed=3, noise=0.18)
    blob("CanopyF", 0.62, (0.50, 0.48, 2.25), mid, seed=4, noise=0.18)
    blob("CanopyB", 0.60, (-0.52, -0.46, 2.20), mid, seed=5, noise=0.18)
    blob("CanopyTop", 0.66, (0.08, -0.05, 2.78), light, seed=6, noise=0.18)
    blob("CanopyTop2", 0.46, (0.42, -0.36, 2.52), light, seed=7, noise=0.18)


def build_tree_b(materials, age='medieval'):
    """Conifer."""
    _, _, dark = _leaf_mats()
    fir = mat_pbr("FirMid", (0.06, 0.28, 0.12), roughness=0.9)
    fir_light = mat_pbr("FirLight", (0.10, 0.36, 0.14), roughness=0.9)
    bark = mat_wood("BarkFir", (0.26, 0.16, 0.09))
    _trunk("TreeB", 0, 0, 0.95, 0.13, bark)
    tiers = [(0.95, 1.05, 0.60), (0.80, 1.00, 1.15), (0.64, 0.95, 1.70), (0.48, 0.90, 2.25), (0.32, 0.85, 2.80)]
    for i, (r, h, z) in enumerate(tiers):
        cone = bmesh_cone(f"Tier_{i}", r, h, 9, (0, 0, z), fir if i % 2 == 0 else fir_light, smooth=False)
        cone.data.transform(Matrix.Rotation(math.radians(i * 20), 4, 'Z'))
        bmesh_cone(f"TierShade_{i}", r * 0.82, 0.10, 9, (0, 0, z - 0.02), dark, smooth=False)


def build_tree_c(materials, age='medieval'):
    """Cluster: a small round tree, a sapling and a bush."""
    mid, light, dark = _leaf_mats()
    bark = mat_wood("BarkC", (0.30, 0.19, 0.10))
    _trunk("TreeC1", -0.35, 0.40, 0.80, 0.11, bark)
    blob("C1Core", 0.62, (-0.35, 0.40, 1.42), mid, seed=11, noise=0.17)
    blob("C1Side", 0.42, (0.02, 0.15, 1.30), dark, seed=12, noise=0.18)
    blob("C1Top", 0.42, (-0.40, 0.36, 1.86), light, seed=13, noise=0.18)
    _trunk("TreeC2", 0.55, -0.35, 0.50, 0.08, bark)
    blob("C2Core", 0.46, (0.55, -0.35, 0.98), light, seed=14, noise=0.17)
    blob("C2Side", 0.32, (0.80, -0.20, 0.82), mid, seed=15, noise=0.18)
    blob("C2Top", 0.30, (0.50, -0.40, 1.30), light, seed=16, noise=0.18)
    blob("BushA", 0.36, (-0.50, -0.50, 0.24), dark, seed=17, noise=0.2, scale=(1.1, 1.1, 0.8), z_min=0)
    blob("BushB", 0.26, (-0.22, -0.72, 0.18), mid, seed=18, noise=0.2, scale=(1.1, 1.1, 0.8), z_min=0)
    _grass_tufts([(0.15, 0.55), (0.25, -0.75), (0.95, 0.05)], light, seed=3)


def build_rock(materials, age='medieval'):
    """Boulder group."""
    mid, light, dark = _rock_mats()
    moss, grass, _ = _leaf_mats()
    blob("BoulderA", 0.72, (-0.15, 0.20, 0.42), mid, seed=21, noise=0.22, subdiv=1, scale=(1.15, 0.95, 0.80), z_min=0)
    blob("BoulderB", 0.48, (0.62, -0.30, 0.26), light, seed=22, noise=0.24, subdiv=1, scale=(1.1, 1.0, 0.75), z_min=0)
    blob("BoulderC", 0.34, (-0.55, -0.62, 0.18), dark, seed=23, noise=0.24, subdiv=1, scale=(1.2, 0.9, 0.7), z_min=0)
    blob("BoulderD", 0.24, (0.30, 0.78, 0.12), mid, seed=24, noise=0.24, subdiv=1, scale=(1.0, 1.1, 0.7), z_min=0)
    blob("Pebble", 0.13, (0.95, 0.30, 0.06), dark, seed=25, noise=0.2, subdiv=1, z_min=0)
    blob("Moss", 0.30, (-0.30, 0.25, 0.86), moss, seed=26, noise=0.2, subdiv=1, scale=(1.3, 1.1, 0.22))
    _grass_tufts([(0.15, -0.75), (-0.95, 0.10), (0.80, 0.62), (-0.10, 0.95)], grass, seed=5)


# ------------------------------------------------------------
# Resource pickups
# ------------------------------------------------------------

def build_berry_bush(materials, age='medieval'):
    """Bush covered in red berries (food pickup)."""
    mid, light, dark = _leaf_mats()
    berry = mat_plain("Berry", (0.85, 0.02, 0.04), roughness=0.25, emission=0.35)
    lumps = [(0.0, 0.0, 0.50, 0.66, mid, 31), (0.52, -0.30, 0.36, 0.46, dark, 32), (-0.48, 0.38, 0.38, 0.48, dark, 33),
             (0.30, 0.50, 0.40, 0.44, light, 34), (-0.36, -0.46, 0.34, 0.42, light, 35), (0.05, -0.05, 0.92, 0.40, light, 36)]
    rng = random.Random(7)
    k = 0
    for (x, y, z, r, mat, seed) in lumps:
        blob(f"BushLump_{seed}", r, (x, y, z), mat, seed=seed, noise=0.16, scale=(1.0, 1.0, 0.85), z_min=0)
        n = int(9 * r / 0.45)
        for _ in range(n):
            # berries on the camera-facing, upper part of each lump
            az = rng.uniform(-math.pi * 0.85, math.pi * 0.35)
            el = rng.uniform(0.05, 1.25)
            rr = r * 1.0
            bx = x + rr * math.cos(el) * math.cos(az)
            by = y + rr * math.cos(el) * math.sin(az)
            bz = z + rr * math.sin(el) * 0.85
            blob(f"Berry_{k}", rng.uniform(0.055, 0.075), (bx, by, bz), berry, seed=k, noise=0.04, subdiv=1, smooth=True)
            k += 1
    bar("BushStem", (0, 0, 0), (0.05, 0.02, 0.4), 0.06, mat_wood("BushWood", (0.28, 0.18, 0.10)))


def build_gold_ore(materials, age='medieval'):
    """Rock outcrop studded with gold nuggets (gold pickup)."""
    mid, light, dark = _rock_mats()
    ore = mat_pbr("OreRock", (0.34, 0.29, 0.24), roughness=0.9)
    gold = mat_plain("Nugget", (1.0, 0.62, 0.05), roughness=0.22, metallic=0.5, emission=0.40, emission_color=(1.0, 0.50, 0.02))
    blob("OreA", 0.70, (-0.10, 0.15, 0.44), ore, seed=41, noise=0.24, subdiv=1, scale=(1.1, 0.95, 0.90), z_min=0)
    blob("OreB", 0.50, (0.58, -0.28, 0.30), dark, seed=42, noise=0.24, subdiv=1, scale=(1.05, 1.0, 0.85), z_min=0)
    blob("OreC", 0.40, (-0.62, -0.48, 0.22), mid, seed=43, noise=0.24, subdiv=1, scale=(1.1, 0.9, 0.75), z_min=0)
    blob("OreD", 0.30, (0.25, 0.75, 0.16), ore, seed=44, noise=0.24, subdiv=1, z_min=0)
    rng = random.Random(9)
    hosts = [(-0.10, 0.15, 0.44, 0.70, 0.90, 9), (0.58, -0.28, 0.30, 0.50, 0.85, 6), (-0.62, -0.48, 0.22, 0.40, 0.75, 4), (0.25, 0.75, 0.16, 0.30, 1.0, 2)]
    k = 0
    for (x, y, z, r, zs, n) in hosts:
        for _ in range(n):
            az = rng.uniform(-math.pi * 0.85, math.pi * 0.35)
            el = rng.uniform(0.10, 1.30)
            rr = r * 0.90
            blob(f"Nugget_{k}", rng.uniform(0.07, 0.14), (x + rr * math.cos(el) * math.cos(az), y + rr * math.cos(el) * math.sin(az), z + rr * math.sin(el) * zs),
                 gold, seed=100 + k, noise=0.30, subdiv=1)
            k += 1
    for i, (x, y) in enumerate(((0.95, 0.25), (0.15, -0.85), (-0.25, -0.95))):     # loose nuggets on the ground
        blob(f"Loose_{i}", 0.08, (x, y, 0.05), gold, seed=200 + i, noise=0.3, subdiv=1, z_min=0)


# ------------------------------------------------------------
# Rubble
# ------------------------------------------------------------

def _rubble(m, radius, n_stone, n_beam, seed, stubs=()):
    rng = random.Random(seed)
    ash = mat_pbr("Ash", (0.15, 0.125, 0.10), roughness=0.95)
    char = mat_pbr("Charred", (0.035, 0.03, 0.025), roughness=0.9)
    tile = mat_pbr("TileShard", (0.55, 0.22, 0.08), roughness=0.8)
    stones = [m['stone'], m['stone_upper'], m['stone_dark'], m['stone_light']]
    # scorched ground: a few overlapping low mounds so the outline is irregular
    dome("RubbleMound", radius * 0.86, (0, 0, 0), ash, segs=18, rings=7, zscale=0.15)
    for k in range(6):
        a = 2 * math.pi * k / 6 + rng.uniform(-0.3, 0.3)
        d = radius * rng.uniform(0.42, 0.62)
        dome(f"RubbleMound_{k}", radius * rng.uniform(0.34, 0.50), (d * math.cos(a), d * math.sin(a), 0), ash,
             segs=12, rings=5, zscale=0.14)

    def mound_z(d):
        return 0.13 * radius * math.sqrt(max(1 - (d / radius) ** 2, 0.0))

    for (sx, sy, length, height, rz) in stubs:           # broken wall stubs
        box(f"Stub_{sx}_{sy}", (length, 0.30, height), (sx, sy, height / 2), m['stone'], rot=(0, 0, rz), bevel=0.03)
        box(f"StubTop_{sx}_{sy}", (length * 0.45, 0.30, height * 0.35), (sx - length * 0.2 * math.cos(math.radians(rz)),
                                                                         sy - length * 0.2 * math.sin(math.radians(rz)), height * 1.15),
            m['stone_upper'], rot=(0, 0, rz), bevel=0.03)
    for i in range(n_stone):
        d = radius * 0.92 * math.sqrt(rng.random())
        a = rng.uniform(0, 2 * math.pi)
        s = rng.uniform(0.16, 0.40) * (1.25 - 0.5 * d / radius)
        size = (s * rng.uniform(0.9, 1.6), s * rng.uniform(0.7, 1.1), s * rng.uniform(0.5, 0.9))
        box(f"Stone_{i}", size, (d * math.cos(a), d * math.sin(a), mound_z(d) + size[2] * 0.35), rng.choice(stones),
            rot=(rng.uniform(-25, 25), rng.uniform(-25, 25), rng.uniform(0, 180)), bevel=0.025)
    for i in range(n_beam):
        d = radius * 0.55 * math.sqrt(rng.random())
        a = rng.uniform(0, 2 * math.pi)
        length = rng.uniform(0.45, 0.80) * radius
        mat = char if i % 4 != 3 else m['wood_dark']
        box(f"Beam_{i}", (length, 0.13, 0.13), (d * math.cos(a), d * math.sin(a), mound_z(d) + 0.22 + 0.05 * i),
            mat, rot=(rng.uniform(0, 40), rng.uniform(-16, 16), rng.uniform(0, 180)))
    for i in range(n_stone // 3):
        d = radius * 0.85 * math.sqrt(rng.random())
        a = rng.uniform(0, 2 * math.pi)
        box(f"Tile_{i}", (0.22, 0.16, 0.03), (d * math.cos(a), d * math.sin(a), mound_z(d) + 0.05), tile,
            rot=(rng.uniform(-15, 15), rng.uniform(-15, 15), rng.uniform(0, 180)))


def build_rubble_small(materials, age='medieval'):
    _rubble(materials, 1.35, 22, 4, seed=51)


def build_rubble_large(materials, age='medieval'):
    _rubble(materials, 2.45, 46, 8, seed=52, stubs=((-1.45, 0.9, 1.5, 0.75, 8), (-0.6, -1.7, 1.1, 0.50, 96)))


# ------------------------------------------------------------
# Construction site
# ------------------------------------------------------------

def build_construction(materials, age='medieval'):
    """Timber scaffolding around half-built stone walls on a foundation."""
    m = materials
    timber = mat_wood("Scaffold", (0.60, 0.42, 0.22))
    plank = mat_wood("Planks", (0.70, 0.52, 0.30))
    rope = mat_plain("Rope", (0.55, 0.45, 0.28), roughness=0.9)

    bmesh_box("SiteFound", (3.10, 3.10, 0.18), (0, 0, 0.09), m['stone_dark'], bevel=0.03)
    BZ = 0.18
    hw, t = 1.25, 0.28
    # rising walls: uneven heights, door gap in front
    walls = [("WallB", (t, 2 * hw), (-hw + t / 2, 0), 1.05), ("WallL", (2 * hw - 2 * t, t), (0, hw - t / 2), 0.85),
             ("WallR", (2 * hw - 2 * t, t), (0, -hw + t / 2), 0.55), ("WallF1", (t, 0.80), (hw - t / 2, -hw + 0.40), 0.45),
             ("WallF2", (t, 0.80), (hw - t / 2, hw - 0.40), 0.70)]
    for name, size, pos, h in walls:
        bmesh_box(name, (size[0], size[1], h), (pos[0], pos[1], BZ + h / 2), m['stone'], bevel=0.02)
    for i, (x, y, z, rz) in enumerate(((-hw + 0.14, -0.6, 1.05, 5), (-hw + 0.14, 0.5, 1.05, -4), (0.4, hw - 0.14, 0.85, 92),
                                       (-0.5, -hw + 0.14, 0.55, 88), (hw - 0.14, hw - 0.5, 0.70, 3))):
        box(f"Course_{i}", (0.24, 0.42, 0.18), (x, y, BZ + z + 0.09), m['stone_upper'], rot=(0, 0, rz), bevel=0.02)
    bmesh_box("FloorJoists", (2 * hw - 2 * t, 2 * hw - 2 * t, 0.03), (0, 0, BZ + 0.015), m['ground'])

    # scaffold: 8 standards, two lifts of ledgers, braces on the visible faces
    s = 1.52
    top = 2.55
    posts = [(-s, -s), (0, -s), (s, -s), (s, 0), (s, s), (0, s), (-s, s), (-s, 0)]
    for i, (x, y) in enumerate(posts):
        bar(f"Standard_{i}", (x, y, BZ), (x, y, BZ + top), 0.075, timber)
    for lift, lz in enumerate((1.15, 2.15)):
        for i in range(8):
            (ax, ay), (bx, by) = posts[i], posts[(i + 1) % 8]
            bar(f"Ledger_{lift}_{i}", (ax, ay, BZ + lz), (bx, by, BZ + lz), 0.06, timber)
    for i, (a, b) in enumerate(((0, 1), (2, 1), (2, 3), (4, 3))):
        (ax, ay), (bx, by) = posts[a], posts[b]
        bar(f"Brace_{i}", (ax, ay, BZ + 0.05), (bx, by, BZ + 1.15), 0.05, timber)
        bar(f"BraceUp_{i}", (bx, by, BZ + 1.15), (ax, ay, BZ + 2.15), 0.05, timber)
    # putlogs and plank decks
    for i, y in enumerate((-s, 0, s)):
        bar(f"PutlogF_{i}", (s, y, BZ + 2.20), (hw - 0.2, y, BZ + 2.20), 0.05, timber)
    for i, x in enumerate((-s, 0, s)):
        bar(f"PutlogR_{i}", (x, -s, BZ + 2.20), (x, -hw + 0.2, BZ + 2.20), 0.05, timber)
        bar(f"PutlogL_{i}", (x, s, BZ + 1.20), (x, hw - 0.2, BZ + 1.20), 0.05, timber)
    for k in range(3):
        bmesh_box(f"DeckF_{k}", (0.13, 2 * s + 0.2, 0.035), (s - 0.08 - k * 0.15, 0, BZ + 2.245), plank)
        bmesh_box(f"DeckR_{k}", (2 * s - 0.5, 0.13, 0.035), (-0.25, -s + 0.08 + k * 0.15, BZ + 2.245), plank)
        bmesh_box(f"DeckL_{k}", (2 * s + 0.2, 0.13, 0.035), (0, s - 0.08 - k * 0.15, BZ + 1.245), plank)
    # ladder up to the front deck
    for sd in (-1, 1):
        bar(f"LadderRail_{sd}", (2.05, 0.75 + sd * 0.13, 0.0), (s + 0.04, 0.75 + sd * 0.13, BZ + 2.45), 0.045, timber)
    for i in range(8):
        f = (i + 0.7) / 8.6
        lx, lz = 2.05 + (s + 0.04 - 2.05) * f, (BZ + 2.45) * f
        bar(f"LadderRung_{i}", (lx, 0.62, lz), (lx, 0.88, lz), 0.03, timber)
    # hoist on the back corner with a block on the rope
    bar("HoistPost", (-s, s, BZ + top), (-s, s, BZ + top + 0.55), 0.075, timber)
    bar("HoistJib", (-s, s, BZ + top + 0.50), (-0.45, 0.45, BZ + top + 0.72), 0.07, timber)
    bar("HoistStay", (-s, s, BZ + top + 0.05), (-0.95, 0.95, BZ + top + 0.60), 0.045, timber)
    cyl("HoistRope", 0.012, 1.25, (-0.45, 0.45, BZ + top - 0.55), rope, segs=5)
    bmesh_box("HoistBlock", (0.30, 0.30, 0.24), (-0.45, 0.45, BZ + top - 0.66), m['stone_upper'], bevel=0.02)

    # materials waiting on the ground
    for k in range(4):
        box(f"PlankStack_{k}", (0.16, 1.30, 0.045), (1.95 + (k % 2) * 0.17, -1.05, 0.03 + (k // 2) * 0.05), plank, rot=(0, 0, 4 * (k % 2)))
    for i, (x, y, z) in enumerate(((1.85, -1.95, 0), (2.10, -1.80, 0), (1.95, -1.88, 0.2))):
        bmesh_box(f"BlockPile_{i}", (0.26, 0.34, 0.20), (x, y, z + 0.10), m['stone_upper'], bevel=0.02)


# ------------------------------------------------------------
# Flag (tinted per nation in game)
# ------------------------------------------------------------

def build_flag(materials, age='medieval'):
    """Short pole with a plain white banner; everything is neutral so a colour tint reads cleanly."""
    cloth = mat_plain("FlagCloth", (1.0, 1.0, 1.0), roughness=0.85, emission=1.0, emission_color=(1.0, 1.0, 1.0))
    pole = mat_pbr("FlagPole", (0.50, 0.50, 0.52), roughness=0.5, metallic=0.2)
    stone = mat_pbr("FlagBase", (0.58, 0.58, 0.58), roughness=0.9)
    cyl("FlagBase", 0.26, 0.12, (0, 0, 0), stone, segs=10)
    cyl("FlagBase2", 0.17, 0.12, (0, 0, 0.12), stone, segs=10)
    cyl("FlagPole", 0.04, 2.35, (0, 0, 0.20), pole, segs=8)
    dome("FlagFinial", 0.075, (0, 0, 2.55), pole, segs=8, rings=4, zscale=1.4)
    # cloth flies toward screen right, with a gentle wave
    n, w, h = 10, 1.25, 0.80
    ux, uy = 0.7071, 0.7071          # along the camera's right vector
    px, py = 0.7071, -0.7071         # toward the camera (wave depth)
    z_top = 2.48
    verts, faces = [], []
    for i in range(n + 1):
        f = i / n
        wave = 0.07 * math.sin(f * math.pi * 2.2) * f
        sag = 0.06 * f * f
        x = 0.04 + f * w
        for zz in (z_top - sag, z_top - h - sag * 0.4):
            verts.append((ux * x + px * wave, uy * x + py * wave, zz))
    for i in range(n):
        a = 2 * i
        faces.append((a, a + 1, a + 3, a + 2))
    pydata("FlagCloth", verts, faces, cloth, smooth=True)


PROP_BUILDERS = {
    'tree_a': build_tree_a,
    'tree_b': build_tree_b,
    'tree_c': build_tree_c,
    'rock': build_rock,
    'berryBush': build_berry_bush,
    'goldOre': build_gold_ore,
    'rubble_small': build_rubble_small,
    'rubble_large': build_rubble_large,
    'construction': build_construction,
    'flag': build_flag,
}
