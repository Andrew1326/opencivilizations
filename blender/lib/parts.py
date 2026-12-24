"""
Extra reusable parts and materials for building / prop models.

Additive companion to geometry.py and materials.py: rotated boxes, cylinders,
beams between two points, gable / hip roofs, domes, arched panels, barrel
vaults, lumpy blobs (foliage, rocks) plus a few simple materials (emission,
brick, plain colour).

Everything bakes its world position into the vertices, so the procedural
materials (which read Object coordinates) vary across the model.
"""

import math
import random

import bpy
import bmesh
from mathutils import Vector, Matrix

from lib.geometry import bmesh_box
from lib.materials import _get_nodes


# ============================================================
# Mesh helpers
# ============================================================

def _finish(name, bm, material=None):
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    mesh = bpy.data.meshes.new(name)
    bm.to_mesh(mesh)
    bm.free()
    mesh.update()
    obj = bpy.data.objects.new(name, mesh)
    bpy.context.collection.objects.link(obj)
    if material is not None:
        obj.data.materials.append(material)
    return obj


def pydata(name, verts, faces, material=None, smooth=False):
    """Mesh from vertex / face lists with consistent normals."""
    bm = bmesh.new()
    bv = [bm.verts.new(v) for v in verts]
    for f in faces:
        try:
            face = bm.faces.new([bv[i] for i in f])
            face.smooth = smooth
        except ValueError:
            pass
    return _finish(name, bm, material)


def box(name, size, origin, material, rot=(0, 0, 0), bevel=0.0):
    """Box rotated by rot (degrees, XYZ euler) around its own centre."""
    obj = bmesh_box(name, size, (0, 0, 0), material, bevel)
    m = Matrix.Translation(origin) @ Matrix.Rotation(math.radians(rot[2]), 4, 'Z') \
        @ Matrix.Rotation(math.radians(rot[1]), 4, 'Y') @ Matrix.Rotation(math.radians(rot[0]), 4, 'X')
    obj.data.transform(m)
    obj.data.update()
    return obj


def cyl(name, r, h, base, material, segs=12, r_top=None, smooth=True, axis='z'):
    """Cylinder / frustum standing on `base` and running +h along `axis`."""
    r2 = r if r_top is None else r_top
    bm = bmesh.new()
    bmesh.ops.create_cone(bm, cap_ends=True, cap_tris=False, segments=segs,
                          radius1=r, radius2=r2, depth=h)
    bx, by, bz = base
    if axis == 'x':
        m = Matrix.Translation((bx + h / 2, by, bz)) @ Matrix.Rotation(math.radians(90), 4, 'Y')
    elif axis == 'y':
        m = Matrix.Translation((bx, by + h / 2, bz)) @ Matrix.Rotation(math.radians(-90), 4, 'X')
    else:
        m = Matrix.Translation((bx, by, bz + h / 2))
    bmesh.ops.transform(bm, matrix=m, verts=bm.verts)
    if smooth and segs > 4:
        for f in bm.faces:
            f.smooth = len(f.verts) <= 4
    return _finish(name, bm, material)


def beam(name, p1, p2, r, material, segs=6, smooth=False, r2=None):
    """Round (or, with segs=4, square) member between two points. r2 = radius at p2 (taper)."""
    p1, p2 = Vector(p1), Vector(p2)
    d = p2 - p1
    length = d.length
    if length < 1e-6:
        return None
    bm = bmesh.new()
    bmesh.ops.create_cone(bm, cap_ends=True, cap_tris=False, segments=segs,
                          radius1=r, radius2=r if r2 is None else r2, depth=length)
    rot = Vector((0, 0, 1)).rotation_difference(d.normalized()).to_matrix().to_4x4()
    m = Matrix.Translation((p1 + p2) / 2) @ rot
    if segs == 4:
        m = m @ Matrix.Rotation(math.radians(45), 4, 'Z')
    bmesh.ops.transform(bm, matrix=m, verts=bm.verts)
    if smooth and segs > 4:
        for f in bm.faces:
            f.smooth = len(f.verts) <= 4
    return _finish(name, bm, material)


def bar(name, p1, p2, t, material):
    """Square-section timber / steel member of side t between two points."""
    return beam(name, p1, p2, t * 0.7071, material, segs=4)


def gable_roof(name, w, d, h, base, material, ridge='y', overhang=0.15, gable_overhang=None):
    """Solid pitched roof over a w (x) by d (y) plan. `ridge` is the axis the ridge runs along."""
    ox, oy, oz = base
    go = overhang if gable_overhang is None else gable_overhang
    if ridge == 'y':
        hw, hd = w / 2 + overhang, d / 2 + go
        v = [(ox - hw, oy - hd, oz), (ox + hw, oy - hd, oz), (ox + hw, oy + hd, oz), (ox - hw, oy + hd, oz),
             (ox, oy - hd, oz + h), (ox, oy + hd, oz + h)]
    else:
        hw, hd = w / 2 + go, d / 2 + overhang
        v = [(ox - hw, oy - hd, oz), (ox - hw, oy + hd, oz), (ox + hw, oy + hd, oz), (ox + hw, oy - hd, oz),
             (ox - hw, oy, oz + h), (ox + hw, oy, oz + h)]
    f = [(0, 3, 5, 4), (1, 2, 5, 4), (0, 1, 4), (2, 3, 5), (0, 1, 2, 3)]
    return pydata(name, v, f, material)


def hip_roof(name, w, d, h, base, material, overhang=0.15):
    """Hipped roof with a real ridge along the longer side (pyramid when square)."""
    ox, oy, oz = base
    hw, hd = w / 2 + overhang, d / 2 + overhang
    rx = max(hw - hd, 0.0)
    ry = max(hd - hw, 0.0)
    v = [(ox - hw, oy - hd, oz), (ox + hw, oy - hd, oz), (ox + hw, oy + hd, oz), (ox - hw, oy + hd, oz)]
    if rx < 1e-4 and ry < 1e-4:
        v.append((ox, oy, oz + h))
        f = [(0, 1, 4), (1, 2, 4), (2, 3, 4), (3, 0, 4), (0, 1, 2, 3)]
    elif rx > 0:
        v += [(ox - rx, oy, oz + h), (ox + rx, oy, oz + h)]
        f = [(0, 1, 5, 4), (1, 2, 5), (2, 3, 4, 5), (3, 0, 4), (0, 1, 2, 3)]
    else:
        v += [(ox, oy - ry, oz + h), (ox, oy + ry, oz + h)]
        f = [(0, 1, 4), (1, 2, 5, 4), (2, 3, 5), (3, 0, 4, 5), (0, 1, 2, 3)]
    return pydata(name, v, f, material)


def dome(name, r, base, material, segs=16, rings=6, zscale=1.0, smooth=True):
    """Hemisphere sitting on `base`."""
    ox, oy, oz = base
    v = []
    for j in range(rings):
        phi = (math.pi / 2) * j / rings
        for i in range(segs):
            a = 2 * math.pi * i / segs
            v.append((ox + r * math.cos(phi) * math.cos(a), oy + r * math.cos(phi) * math.sin(a),
                      oz + r * math.sin(phi) * zscale))
    v.append((ox, oy, oz + r * zscale))
    top = len(v) - 1
    f = []
    for j in range(rings - 1):
        for i in range(segs):
            a, b = j * segs + i, j * segs + (i + 1) % segs
            f.append((a, b, b + segs, a + segs))
    last = (rings - 1) * segs
    for i in range(segs):
        f.append((last + i, last + (i + 1) % segs, top))
    f.append(tuple(range(segs)))
    obj = pydata(name, v, f, material, smooth=smooth)
    if smooth:
        obj.data.polygons[len(obj.data.polygons) - 1].use_smooth = False
    return obj


def extrude_profile(name, prof, origin, material, facing='x', depth=0.06):
    """Public wrapper: extrude any 2D outline (u across, v up) into a slab on a wall plane."""
    return _extrude_profile(name, prof, origin, material, facing, depth)


def _extrude_profile(name, prof, origin, material, facing, depth):
    """Extrude a 2D profile (u across, v up) lying on a wall plane. facing: 'x' or 'y'."""
    ox, oy, oz = origin
    n = len(prof)
    v = []
    for off in (-depth / 2, depth / 2):
        for (u, w) in prof:
            v.append((ox + off, oy + u, oz + w) if facing == 'x' else (ox + u, oy + off, oz + w))
    f = [tuple(range(n)), tuple(range(n, 2 * n))]
    for i in range(n):
        j = (i + 1) % n
        f.append((i, j, n + j, n + i))
    return pydata(name, v, f, material)


def arch_panel(name, w, h, origin, material, facing='x', depth=0.05, segs=8):
    """Slab with a semicircular head (window, door, niche). origin = bottom centre, h = full height."""
    r = w / 2
    hr = max(h - r, 0.0)
    prof = [(-r, 0), (r, 0)]
    for i in range(segs + 1):
        a = math.pi * i / segs
        prof.append((r * math.cos(a), hr + r * math.sin(a)))
    return _extrude_profile(name, prof, origin, material, facing, depth)


def half_disc(name, r, origin, material, facing='x', depth=0.06, segs=12, zscale=1.0):
    """Solid semicircular wall (end wall of a barrel vault). origin = bottom centre."""
    prof = [(r * math.cos(math.pi * i / segs), r * math.sin(math.pi * i / segs) * zscale)
            for i in range(segs + 1)]
    return _extrude_profile(name, prof, origin, material, facing, depth)


def vault(name, r, length, base, material, axis='x', segs=12, thickness=0.08, zscale=1.0):
    """Barrel vault shell (half tube) centred on `base`, running along `axis`."""
    ox, oy, oz = base
    ri = r - thickness
    v = []
    for end in (-length / 2, length / 2):
        for rad in (r, ri):
            for i in range(segs + 1):
                a = math.pi * i / segs
                u, w = rad * math.cos(a), rad * math.sin(a) * zscale
                v.append((ox + end, oy + u, oz + w) if axis == 'x' else (ox + u, oy + end, oz + w))
    n = segs + 1
    f = []
    for i in range(segs):
        f.append((i, i + 1, 2 * n + i + 1, 2 * n + i))                    # outer skin
        f.append((n + i, n + i + 1, 3 * n + i + 1, 3 * n + i))            # inner skin
        f.append((i, i + 1, n + i + 1, n + i))                            # near end rim
        f.append((2 * n + i, 2 * n + i + 1, 3 * n + i + 1, 3 * n + i))    # far end rim
    f.append((0, n, 3 * n, 2 * n))
    f.append((segs, n + segs, 3 * n + segs, 2 * n + segs))
    return pydata(name, v, f, material, smooth=True)


def blob(name, r, center, material, seed=0, noise=0.18, subdiv=2, scale=(1, 1, 1), smooth=False, z_min=None):
    """Lumpy icosphere for foliage, boulders, heaps. z_min flattens the underside."""
    rng = random.Random(seed)
    bm = bmesh.new()
    bmesh.ops.create_icosphere(bm, subdivisions=subdiv, radius=1.0)
    cx, cy, cz = center
    for v in bm.verts:
        k = r * (1 + rng.uniform(-noise, noise))
        z = cz + v.co.z * k * scale[2]
        if z_min is not None:
            z = max(z, z_min)
        v.co = Vector((cx + v.co.x * k * scale[0], cy + v.co.y * k * scale[1], z))
    for f in bm.faces:
        f.smooth = smooth
    return _finish(name, bm, material)


def merlons(prefix, cx, cy, hx, hy, z, material, size=0.22, height=0.26, depth=0.16, sides='FBLR', bevel=0.0):
    """Crenellation blocks around a rectangle (hx, hy = half extents to the outer face).
    F=+x, B=-x, R=-y, L=+y."""
    def run(length):
        n = max(2, int(round(length / (size * 2))))
        step = length / n
        return [(-length / 2 + step * (i + 0.5)) for i in range(n)]

    k = 0
    for side in sides:
        if side in 'FB':
            x = cx + (hx - depth / 2) * (1 if side == 'F' else -1)
            for y in run(2 * hy):
                bmesh_box(f"{prefix}_{side}{k}", (depth, size, height), (x, cy + y, z + height / 2), material, bevel)
                k += 1
        else:
            y = cy + (hy - depth / 2) * (-1 if side == 'R' else 1)
            for x in run(2 * hx):
                bmesh_box(f"{prefix}_{side}{k}", (size, depth, height), (cx + x, y, z + height / 2), material, bevel)
                k += 1


def flag(name, top, material, pole_mat, pole_h=0.8, w=0.45, h=0.28, direction=(0, 1)):
    """Small flag on a pole. `top` is the base of the pole."""
    x, y, z = top
    cyl(f"{name}_Pole", 0.022, pole_h, top, pole_mat, segs=6)
    dx, dy = direction
    z1, z0 = z + pole_h - 0.03, z + pole_h - 0.03 - h
    v = [(x, y, z0), (x + dx * w, y + dy * w, z0 + h * 0.18), (x + dx * w, y + dy * w, z1 - h * 0.18), (x, y, z1)]
    return pydata(f"{name}_Cloth", v, [(0, 1, 2, 3)], material)


def point_glow(name, location, color=(1.0, 0.45, 0.12), energy=60.0, radius=0.15):
    """Small coloured point light (forge fire, status lights)."""
    light = bpy.data.lights.new(name, 'POINT')
    light.energy = energy
    light.color = color
    light.shadow_soft_size = radius
    obj = bpy.data.objects.new(name, light)
    obj.location = location
    bpy.context.collection.objects.link(obj)
    return obj


# ============================================================
# Materials
# ============================================================

def mat_plain(name, color, roughness=0.6, metallic=0.0, emission=0.0, emission_color=None):
    """Uniform Principled material, optionally self-lit."""
    mat = bpy.data.materials.new(name)
    _, _, bsdf = _get_nodes(mat)
    bsdf.inputs['Base Color'].default_value = (*color, 1)
    bsdf.inputs['Roughness'].default_value = roughness
    bsdf.inputs['Metallic'].default_value = metallic
    if emission > 0:
        bsdf.inputs['Emission Color'].default_value = (*(emission_color or color), 1)
        bsdf.inputs['Emission Strength'].default_value = emission
    return mat


def mat_emit(name, color, strength=8.0):
    """Glowing material (embers, lamps, status LEDs)."""
    return mat_plain(name, color, roughness=0.5, emission=strength)


def mat_brick(name, brick=(0.50, 0.19, 0.11), mortar=(0.55, 0.50, 0.44), scale=3.6):
    """Running-bond brick that works on walls facing either axis (u = x + y, v = z)."""
    mat = bpy.data.materials.new(name)
    nodes, links, bsdf = _get_nodes(mat)
    coord = nodes.new('ShaderNodeTexCoord')
    sep = nodes.new('ShaderNodeSeparateXYZ')
    links.new(coord.outputs['Object'], sep.inputs['Vector'])
    add = nodes.new('ShaderNodeMath')
    add.operation = 'ADD'
    links.new(sep.outputs['X'], add.inputs[0])
    links.new(sep.outputs['Y'], add.inputs[1])
    comb = nodes.new('ShaderNodeCombineXYZ')
    links.new(add.outputs['Value'], comb.inputs['X'])
    links.new(sep.outputs['Z'], comb.inputs['Y'])

    tex = nodes.new('ShaderNodeTexBrick')
    r, g, b = brick
    tex.inputs['Color1'].default_value = (r * 1.15, g * 1.12, b * 1.10, 1)
    tex.inputs['Color2'].default_value = (r * 0.78, g * 0.76, b * 0.76, 1)
    tex.inputs['Mortar'].default_value = (*mortar, 1)
    tex.inputs['Scale'].default_value = scale
    tex.inputs['Mortar Size'].default_value = 0.018
    tex.inputs['Bias'].default_value = 0.1
    links.new(comb.outputs['Vector'], tex.inputs['Vector'])

    stain = nodes.new('ShaderNodeTexNoise')
    stain.inputs['Scale'].default_value = 2.2
    stain.inputs['Detail'].default_value = 4.0
    links.new(coord.outputs['Object'], stain.inputs['Vector'])
    mix = nodes.new('ShaderNodeMixRGB')
    mix.blend_type = 'MULTIPLY'
    mix.inputs['Fac'].default_value = 0.35
    links.new(tex.outputs['Color'], mix.inputs['Color1'])
    links.new(stain.outputs['Color'], mix.inputs['Color2'])
    links.new(mix.outputs['Color'], bsdf.inputs['Base Color'])
    bsdf.inputs['Roughness'].default_value = 0.85

    bump = nodes.new('ShaderNodeBump')
    bump.inputs['Strength'].default_value = 0.5
    bump.inputs['Distance'].default_value = 0.02
    inv = nodes.new('ShaderNodeMath')
    inv.operation = 'SUBTRACT'
    inv.inputs[0].default_value = 1.0
    links.new(tex.outputs['Fac'], inv.inputs[1])
    links.new(inv.outputs['Value'], bump.inputs['Height'])
    links.new(bump.outputs['Normal'], bsdf.inputs['Normal'])
    return mat
