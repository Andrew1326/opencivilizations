"""
Shared kit for procedural units.

A unit is a tree of empties ("joints") with rigid blocky meshes hanging off
them. Animations are plain functions pose(t) with t in [0, 1): they set joint
rotations/locations directly, so a loop sampled at t = i / frames is seamless
by construction and nothing depends on keyframes or NLA state.

Conventions (same as the archer):
  - the unit faces -Y at yaw 0, its left side is +X, up is +Z
  - the root empty sits on the ground point (0, 0, 0); render_unit.py only
    rotates the root around Z to get the eight directions
  - angles passed to the helpers are in degrees
"""

import math

import bpy
import bmesh
from mathutils import Matrix, Vector


# ── Rig containers ───────────────────────────────────────────────────

class Animation:
    """A sampled animation: `frames` columns in the sheet, pose(t) for t in [0, 1)."""

    def __init__(self, frames, pose):
        self.frames = frames
        self.pose = pose

    def apply(self, index):
        self.pose(index / self.frames)
        bpy.context.view_layer.update()


class UnitRig:
    """What a unit builder returns: the root object and its named animations."""

    def __init__(self, root, animations):
        self.root = root
        self.animations = animations


# ── Scene helpers ────────────────────────────────────────────────────

def clear_prefix(prefix):
    """Remove objects/meshes/materials left over from a previous build."""
    for obj in list(bpy.data.objects):
        if obj.name.startswith(prefix):
            bpy.data.objects.remove(obj, do_unlink=True)
    for mesh in list(bpy.data.meshes):
        if mesh.name.startswith(prefix) and mesh.users == 0:
            bpy.data.meshes.remove(mesh)
    for m in list(bpy.data.materials):
        if m.name.startswith(prefix) and m.users == 0:
            bpy.data.materials.remove(m)


def mat(name, color, roughness=0.7, metallic=0.0, emission=0.0, alpha=1.0):
    """Flat single-colour Principled material."""
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    bsdf = next(n for n in m.node_tree.nodes if n.type == 'BSDF_PRINCIPLED')
    bsdf.inputs['Base Color'].default_value = (*color, 1)
    bsdf.inputs['Roughness'].default_value = roughness
    bsdf.inputs['Metallic'].default_value = metallic
    if emission > 0:
        bsdf.inputs['Emission Color'].default_value = (*color, 1)
        bsdf.inputs['Emission Strength'].default_value = emission
    if alpha < 1.0:
        bsdf.inputs['Alpha'].default_value = alpha
    return m


def joint(name, parent=None, loc=(0, 0, 0)):
    """An empty used as a pivot. Children are positioned in its local space."""
    obj = bpy.data.objects.new(name, None)
    obj.empty_display_size = 0.1
    bpy.context.collection.objects.link(obj)
    obj.parent = parent
    obj.location = loc
    obj.rotation_mode = 'XYZ'
    return obj


def _finish(name, bm, loc, material, parent, rot, smooth=False):
    mesh = bpy.data.meshes.new(name)
    bm.to_mesh(mesh)
    bm.free()
    if smooth:
        for p in mesh.polygons:
            p.use_smooth = True
        mesh.set_sharp_from_angle(angle=math.radians(50))
    mesh.update()
    obj = bpy.data.objects.new(name, mesh)
    bpy.context.collection.objects.link(obj)
    if material:
        mesh.materials.append(material)
    obj.parent = parent
    obj.location = loc
    obj.rotation_mode = 'XYZ'
    obj.rotation_euler = [math.radians(a) for a in rot]
    return obj


def box(name, size, loc=(0, 0, 0), material=None, parent=None, rot=(0, 0, 0), taper=None):
    """Box centred on `loc`. taper=(sx, sy) scales the top face (for wedges and tapers)."""
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1.0)
    for v in bm.verts:
        v.co.x *= size[0]
        v.co.y *= size[1]
        v.co.z *= size[2]
        if taper and v.co.z > 0:
            v.co.x *= taper[0]
            v.co.y *= taper[1]
    return _finish(name, bm, loc, material, parent, rot)


def cyl(name, radius, length, loc=(0, 0, 0), material=None, parent=None,
        axis='Z', segments=12, radius2=None, rot=(0, 0, 0)):
    """Cylinder (or cone when radius2 differs) centred on `loc`, running along `axis`."""
    bm = bmesh.new()
    r2 = radius if radius2 is None else radius2
    bmesh.ops.create_cone(bm, cap_ends=True, cap_tris=False, segments=segments,
                          radius1=radius, radius2=r2, depth=length)
    if axis == 'X':
        bmesh.ops.rotate(bm, verts=bm.verts, cent=(0, 0, 0),
                         matrix=Matrix.Rotation(math.radians(90), 3, 'Y'))
    elif axis == 'Y':
        bmesh.ops.rotate(bm, verts=bm.verts, cent=(0, 0, 0),
                         matrix=Matrix.Rotation(math.radians(-90), 3, 'X'))
    return _finish(name, bm, loc, material, parent, rot, smooth=True)


def ball(name, radius, loc=(0, 0, 0), material=None, parent=None,
         scale=(1, 1, 1), segments=14, rings=8, rot=(0, 0, 0)):
    """UV sphere, optionally squashed."""
    bm = bmesh.new()
    bmesh.ops.create_uvsphere(bm, u_segments=segments, v_segments=rings, radius=radius)
    for v in bm.verts:
        v.co.x *= scale[0]
        v.co.y *= scale[1]
        v.co.z *= scale[2]
    return _finish(name, bm, loc, material, parent, rot, smooth=True)


def dome(name, radius, loc=(0, 0, 0), material=None, parent=None,
         scale=(1, 1, 1), segments=14, rot=(0, 0, 0), cut=0.0):
    """Upper part of a sphere (everything above z = cut * radius), closed underneath."""
    bm = bmesh.new()
    bmesh.ops.create_uvsphere(bm, u_segments=segments, v_segments=10, radius=radius)
    geom = bm.verts[:] + bm.edges[:] + bm.faces[:]
    res = bmesh.ops.bisect_plane(bm, geom=geom, plane_co=(0, 0, cut * radius),
                                 plane_no=(0, 0, -1), clear_outer=False, clear_inner=False)
    below = [v for v in bm.verts if v.co.z < cut * radius - 1e-5]
    bmesh.ops.delete(bm, geom=below, context='VERTS')
    edges = [e for e in bm.edges if e.is_boundary]
    if edges:
        bmesh.ops.holes_fill(bm, edges=edges)
    for v in bm.verts:
        v.co.x *= scale[0]
        v.co.y *= scale[1]
        v.co.z *= scale[2]
    return _finish(name, bm, loc, material, parent, rot, smooth=True)


def set_rot(obj, x=0.0, y=0.0, z=0.0):
    obj.rotation_euler = (math.radians(x), math.radians(y), math.radians(z))


def set_visible(obj, visible):
    obj.hide_render = not visible
    obj.hide_viewport = not visible


def world_min_z(objects):
    """Lowest world-space z of the given mesh objects (after a view-layer update)."""
    bpy.context.view_layer.update()
    low = float('inf')
    for obj in objects:
        mw = obj.matrix_world
        for corner in obj.bound_box:
            low = min(low, (mw @ Vector(corner)).z)
    return low


# ── Timing helpers ───────────────────────────────────────────────────

def _smooth(u):
    return u * u * (3.0 - 2.0 * u)


def keyed(t, keys, ease=True):
    """Cyclic keyframe lookup.

    keys: [(time, value), ...] with times ascending in [0, 1); the curve wraps
    from the last key back to the first, so loops close on their own.
    Values are floats or equal-length tuples.
    """
    t = t % 1.0
    pts = list(keys)
    pts.append((pts[0][0] + 1.0, pts[0][1]))
    if t < pts[0][0]:
        t += 1.0
    for (t0, v0), (t1, v1) in zip(pts, pts[1:]):
        if t0 <= t <= t1:
            u = 0.0 if t1 == t0 else (t - t0) / (t1 - t0)
            if ease:
                u = _smooth(u)
            if isinstance(v0, (tuple, list)):
                return tuple(a + (b - a) * u for a, b in zip(v0, v1))
            return v0 + (v1 - v0) * u
    return pts[-1][1]


def wave(t, phase=0.0):
    """sin of a full turn per loop."""
    return math.sin(2.0 * math.pi * (t + phase))


# ── Blocky humanoid ──────────────────────────────────────────────────

def build_humanoid(prefix, parent, mats, scale=1.0):
    """Build a chunky block figure about 1.9 units tall (same height as the archer).

    mats needs: skin, top, bottom, boot, belt. Optional: sleeve (defaults to top).
    Returns a dict of joints plus 'feet' (boot meshes, for grounding) and
    'base' (the scaled empty everything hangs from).

    Joint signs, with the figure facing -Y:
      hip/shoulder x < 0  → limb swings forward
      knee x > 0          → shin folds back
      elbow x < 0         → forearm folds forward
      shoulder_l y < 0 / shoulder_r y > 0 → arm lifts sideways
      spine x > 0         → lean forward;  spine z > 0 → turn to the left
    """
    P = prefix
    sleeve = mats.get('sleeve', mats['top'])
    J = {}

    base = joint(P + "Base", parent)
    base.scale = (scale, scale, scale)
    J['base'] = base

    # Pelvis: moving/rotating this moves the whole figure.
    body = joint(P + "Body", base, (0, 0, 0.88))
    J['body'] = body
    box(P + "Pelvis", (0.42, 0.26, 0.20), (0, 0, 0.0), mats['bottom'], body)
    box(P + "Skirt", (0.50, 0.32, 0.20), (0, 0, 0.02), mats['top'], body, taper=(0.92, 0.92))
    box(P + "Belt", (0.50, 0.33, 0.07), (0, 0, 0.11), mats['belt'], body)

    # Torso
    spine = joint(P + "Spine", body, (0, 0, 0.10))
    J['spine'] = spine
    box(P + "Torso", (0.50, 0.30, 0.46), (0, 0, 0.25), mats['top'], spine, taper=(1.06, 1.0))

    # Head
    head = joint(P + "Head", spine, (0, 0, 0.50))
    J['head'] = head
    cyl(P + "Neck", 0.08, 0.10, (0, 0, 0.03), mats['skin'], head, segments=8)
    ball(P + "Skull", 0.20, (0, 0, 0.25), mats['skin'], head, scale=(1.0, 1.0, 1.0))

    # Arms
    for side, sx in (('l', 1), ('r', -1)):
        sh = joint(P + f"Shoulder_{side}", spine, (sx * 0.325, 0, 0.42))
        J[f'shoulder_{side}'] = sh
        box(P + f"UpperArm_{side}", (0.16, 0.17, 0.34), (0, 0, -0.12), sleeve, sh)
        el = joint(P + f"Elbow_{side}", sh, (0, 0, -0.28))
        J[f'elbow_{side}'] = el
        box(P + f"Forearm_{side}", (0.13, 0.14, 0.30), (0, 0, -0.12), mats['skin'], el)
        hand = joint(P + f"Hand_{side}", el, (0, 0, -0.30))
        J[f'hand_{side}'] = hand
        box(P + f"Fist_{side}", (0.13, 0.13, 0.11), (0, 0, 0.0), mats['skin'], hand)

    # Legs
    feet = []
    for side, sx in (('l', 1), ('r', -1)):
        hip = joint(P + f"Hip_{side}", body, (sx * 0.12, 0, -0.04))
        J[f'hip_{side}'] = hip
        box(P + f"Thigh_{side}", (0.20, 0.21, 0.46), (0, 0, -0.19), mats['bottom'], hip)
        knee = joint(P + f"Knee_{side}", hip, (0, 0, -0.40))
        J[f'knee_{side}'] = knee
        box(P + f"Shin_{side}", (0.17, 0.18, 0.36), (0, 0, -0.16), mats['bottom'], knee)
        boot = box(P + f"Boot_{side}", (0.19, 0.30, 0.13), (0, -0.045, -0.375), mats['boot'], knee)
        feet.append(boot)
    J['feet'] = feet
    return J


def ground_humanoid(J, extra=0.0):
    """Drop/raise the pelvis so the lowest boot touches the ground."""
    body = J['body']
    low = world_min_z(J['feet'])
    scale = J['base'].scale.z
    body.location.z += (extra - low) / scale


def pose_walk_legs(J, t, stride=30.0, knee_lift=50.0):
    """Leg part of a walk loop: one full stride per loop, left leg leads."""
    s = math.sin(2 * math.pi * t)
    c = math.cos(2 * math.pi * t)
    # forward swing angle; the knee folds while the leg travels forward
    set_rot(J['hip_l'], x=-stride * s)
    set_rot(J['hip_r'], x=stride * s)
    set_rot(J['knee_l'], x=6 + knee_lift * max(0.0, c) ** 1.3)
    set_rot(J['knee_r'], x=6 + knee_lift * max(0.0, -c) ** 1.3)
    return s, c


# ── Extra mesh builders ──────────────────────────────────────────────

def prism_x(name, profile, width, loc=(0, 0, 0), material=None, parent=None, rot=(0, 0, 0)):
    """Extrude a convex (y, z) outline along X, centred on x = 0."""
    bm = bmesh.new()
    hw = width / 2.0
    left = [bm.verts.new((-hw, y, z)) for y, z in profile]
    right = [bm.verts.new((hw, y, z)) for y, z in profile]
    n = len(profile)
    bm.faces.new(left)
    bm.faces.new(list(reversed(right)))
    for i in range(n):
        j = (i + 1) % n
        bm.faces.new([left[j], left[i], right[i], right[j]])
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    return _finish(name, bm, loc, material, parent, rot)


def studs(name, points, size, material=None, parent=None):
    """Many small cubes in one mesh (rivets, bolt heads). points are parent-local."""
    bm = bmesh.new()
    for p in points:
        geom = bmesh.ops.create_cube(bm, size=size)
        bmesh.ops.translate(bm, verts=geom['verts'], vec=p)
    return _finish(name, bm, (0, 0, 0), material, parent, (0, 0, 0))


def path_points(outline, spacing, offset=0.0):
    """Walk a closed (y, z) outline and return evenly spaced (y, z, angle_deg) samples.

    `offset` (in units of spacing, 0..1) slides the samples along the outline,
    which is what animates a track: one full spacing per loop is seamless.
    """
    pts = list(outline)
    segs = []
    total = 0.0
    for a, b in zip(pts, pts[1:] + pts[:1]):
        length = math.hypot(b[0] - a[0], b[1] - a[1])
        segs.append((a, b, length))
        total += length
    count = max(1, round(total / spacing))
    step = total / count
    out = []
    for i in range(count):
        d = ((i + offset) % count) * step
        for a, b, length in segs:
            if d <= length:
                u = d / length
                ang = math.degrees(math.atan2(b[1] - a[1], b[0] - a[0]))
                out.append((a[0] + (b[0] - a[0]) * u, a[1] + (b[1] - a[1]) * u, ang))
                break
            d -= length
    return out
