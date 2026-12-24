"""
CLI entry point — render a unit's animation frames as a sprite sheet.

Renders each frame of a chosen animation from each direction, then composites
all frames into one sprite sheet PNG.

Usage:
  blender --background --python blender/render_unit.py -- --unit warrior --anim move
  blender --background --python blender/render_unit.py -- --unit warrior --anim attack
  blender --background --python blender/render_unit.py -- --unit rangedShooter --anim shoot
  blender --background --python blender/render_unit.py -- --unit tank --anim attack \
      --only-dirs 0,2 --output /tmp/test_sheet.png

Set CYCLES_DEVICE=CPU to keep the GPU free.

Output: A sprite sheet with rows = directions, columns = frames.
  Rows are screen-compass directions, clockwise starting from "toward the
  camera": S (down), SW (down-left), W (left), NW, N (up/away), NE, E (right), SE.

Also generates a JSON metadata file alongside the PNG.

Units:
  rangedShooter           move, shoot
  warrior, cavalry,
  catapult, tank, bomber  move, attack
  villager                move
"""

import sys
import os
import argparse
import json
import math

sys.path.insert(0, os.path.dirname(__file__))

import bpy
from lib.scene_setup import setup_scene, setup_camera, setup_lighting, setup_compositing, add_shadow_catcher

# Registry of unit builders
UNIT_BUILDERS = {}


def _load_builders():
    from units.ranged_shooter import build_ranged_shooter
    from units.warrior import build_warrior
    from units.cavalry import build_cavalry
    from units.catapult import build_catapult
    from units.tank import build_tank
    from units.bomber import build_bomber
    from units.villager import build_villager
    UNIT_BUILDERS['rangedShooter'] = build_ranged_shooter
    UNIT_BUILDERS['warrior'] = build_warrior
    UNIT_BUILDERS['cavalry'] = build_cavalry
    UNIT_BUILDERS['catapult'] = build_catapult
    UNIT_BUILDERS['tank'] = build_tank
    UNIT_BUILDERS['bomber'] = build_bomber
    UNIT_BUILDERS['villager'] = build_villager


def parse_args():
    argv = sys.argv
    if "--" in argv:
        argv = argv[argv.index("--") + 1:]
    else:
        argv = []

    parser = argparse.ArgumentParser(description="Render unit animation sprite sheet.")
    parser.add_argument("--unit", required=True, help="Unit key, e.g. rangedShooter, warrior, tank")
    parser.add_argument("--anim", required=True, help="Animation: move, attack (shoot for rangedShooter)")
    parser.add_argument("--directions", type=int, default=8,
                        help="Number of rotation directions (4 or 8). Default: 8")
    parser.add_argument("--frame-size", type=int, default=128,
                        help="Size of each frame in pixels (square). Default: 128")
    parser.add_argument("--samples", type=int, default=64,
                        help="Cycles samples per frame. Default: 64")
    parser.add_argument("--output", default=None,
                        help="Output path. Default: client/public/assets/units/{unit}_{anim}.png")
    parser.add_argument("--blend-output", default=None,
                        help="Save .blend file for inspection. Optional.")
    parser.add_argument("--only-dirs", default=None,
                        help="Comma-separated direction indices to render (test strips). Needs --output.")
    parser.add_argument("--threads", type=int, default=0,
                        help="Render threads (0 = all cores). Use when running several renders at once.")
    parser.add_argument("--shadow", choices=('soft', 'legacy'), default='soft',
                        help="soft: short soft shadow that stays inside the frame (default). "
                             "legacy: the original long hard shadow.")
    parser.add_argument("--legacy-directions", action='store_true',
                        help="Row order of the first archer sheets (starts 45° off, runs the other way).")
    return parser.parse_args(argv)


# ── Rigs ─────────────────────────────────────────────────────────────

# Keyframed NLA animations of the armature-based archer
NLA_ANIMS = {
    'move':  {'track': 'Walk',  'frame_start': 1, 'frame_end': 24, 'frame_step': 3},   # 8 frames
    'shoot': {'track': 'Shoot', 'frame_start': 1, 'frame_end': 30, 'frame_step': 3},   # 10 frames
}


class _NlaAnimation:
    """Animation stored as an NLA track on an armature (the archer)."""

    def __init__(self, arm_obj, config):
        self.arm_obj = arm_obj
        self.config = config
        self.frame_numbers = list(range(config['frame_start'], config['frame_end'] + 1,
                                        config['frame_step']))
        self.frames = len(self.frame_numbers)

    def activate(self):
        anim_data = self.arm_obj.animation_data
        for track in anim_data.nla_tracks:
            track.mute = track.name != self.config['track']
        anim_data.action = None   # nothing may override the NLA

    def apply(self, index):
        bpy.context.scene.frame_set(self.frame_numbers[index])
        bpy.context.view_layer.update()


class _NlaRig:
    def __init__(self, arm_obj):
        self.root = arm_obj
        self.animations = {name: _NlaAnimation(arm_obj, cfg) for name, cfg in NLA_ANIMS.items()}


def _as_rig(built):
    """Builders return a UnitRig; the archer still returns (armature, walk, shoot)."""
    if isinstance(built, tuple):
        return _NlaRig(built[0])
    return built


# ── Directions ───────────────────────────────────────────────────────

# The camera sits at azimuth 45° and every unit faces -Y at yaw 0, so a yaw of
# +45° turns it straight toward the camera.
CAMERA_FACING_YAW = 45.0


def _direction_yaw(dir_idx, num_directions, legacy=False):
    """Yaw (degrees) of the unit root for a sheet row."""
    step = 360.0 / num_directions
    if legacy:
        return dir_idx * step
    # clockwise on screen = clockwise seen from above = decreasing yaw
    return CAMERA_FACING_YAW - dir_idx * step


def _direction_labels(n):
    """Return direction labels for n directions (clockwise from South)."""
    if n == 8:
        return ['S', 'SW', 'W', 'NW', 'N', 'NE', 'E', 'SE']
    elif n == 4:
        return ['S', 'W', 'N', 'E']
    else:
        return [f"{int(i * 360 / n)}deg" for i in range(n)]


# ── Lighting ─────────────────────────────────────────────────────────

def _soften_unit_shadow(sun_elevation=73.0, sun_size=14.0):
    """Units get a short, soft shadow that fits inside the 128 px cell.

    The scene's main light is the sun disc of the sky texture. At its default
    45° and pin-sharp size it throws a hard shadow as long as the unit is tall,
    which runs out of the frame. A higher, wider sun keeps the same light
    direction and gives a soft patch under the figure.
    """
    world = bpy.context.scene.world
    for node in world.node_tree.nodes:
        if node.type == 'TEX_SKY':
            node.sun_elevation = math.radians(sun_elevation)
            node.sun_size = math.radians(sun_size)


# ── Rendering ────────────────────────────────────────────────────────

def _render_frames(scene, animation, row, tmp_dir):
    """Render all frames for one direction. Returns list of frame file paths."""
    frames = []
    for i in range(animation.frames):
        animation.apply(i)
        filepath = os.path.join(tmp_dir, f"row{row:02d}_f{i:03d}.png")
        scene.render.filepath = filepath
        bpy.ops.render.render(write_still=True)
        frames.append(filepath)
    return frames


# Alpha below this is render haze around the shadow, not shadow: cut it so the
# background is really transparent (and the PNG compresses).
ALPHA_FLOOR = 0.07


def _composite_sprite_sheet(all_frames, frames_per_dir, frame_size, output_path, clean_alpha=True):
    """Stitch individual frame renders into a sprite sheet.

    Layout: rows = directions (first row at the top), columns = frames.
    """
    import numpy as np

    num_rows = len(all_frames)
    sheet_w = frames_per_dir * frame_size
    sheet_h = num_rows * frame_size
    pixels = np.zeros((sheet_h, sheet_w, 4), dtype=np.float32)

    for row, row_frames in enumerate(all_frames):
        for col, filepath in enumerate(row_frames):
            if not os.path.exists(filepath):
                continue
            frame_img = bpy.data.images.load(filepath)
            if frame_img.size[0] != frame_size or frame_img.size[1] != frame_size:
                frame_img.scale(frame_size, frame_size)
            buf = np.empty(frame_size * frame_size * 4, dtype=np.float32)
            frame_img.pixels.foreach_get(buf)
            bpy.data.images.remove(frame_img)

            # Blender images are bottom-up: the first sheet row is the top one
            y0 = (num_rows - 1 - row) * frame_size
            x0 = col * frame_size
            pixels[y0:y0 + frame_size, x0:x0 + frame_size] = buf.reshape(frame_size, frame_size, 4)

    if clean_alpha:
        alpha = np.clip((pixels[..., 3] - ALPHA_FLOOR) / (1.0 - ALPHA_FLOOR), 0.0, 1.0)
        pixels[..., 3] = alpha
        pixels[alpha <= 0.0, :3] = 0.0

    sheet = bpy.data.images.new("SpriteSheet", width=sheet_w, height=sheet_h, alpha=True)
    sheet.pixels.foreach_set(pixels.ravel())
    sheet.filepath_raw = output_path
    sheet.file_format = 'PNG'
    sheet.save()
    bpy.data.images.remove(sheet)


def _write_metadata(output_path, unit_name, anim_name, labels, frames_per_dir, frame_size):
    """Write a JSON metadata file alongside the sprite sheet."""
    meta = {
        'unit': unit_name,
        'animation': anim_name,
        'frameWidth': frame_size,
        'frameHeight': frame_size,
        'framesPerDirection': frames_per_dir,
        'directions': len(labels),
        'directionOrder': labels,
        'sheetWidth': frames_per_dir * frame_size,
        'sheetHeight': len(labels) * frame_size,
    }
    meta_path = os.path.splitext(output_path)[0] + '.json'
    with open(meta_path, 'w') as f:
        json.dump(meta, f, indent=2)
    print(f"Metadata: {meta_path}")


def main():
    args = parse_args()
    _load_builders()

    if args.unit not in UNIT_BUILDERS:
        print(f"ERROR: Unknown unit '{args.unit}'. Available: {', '.join(UNIT_BUILDERS.keys())}")
        sys.exit(1)

    rows = list(range(args.directions))
    if args.only_dirs:
        if not args.output:
            print("ERROR: --only-dirs renders a partial sheet; give it an --output path.")
            sys.exit(1)
        rows = [int(x) for x in args.only_dirs.split(',')]

    # Output path
    if args.output:
        output = args.output
    else:
        project_root = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
        output = os.path.join(project_root, "client", "public", "assets", "units",
                              f"{args.unit}_{args.anim}.png")
    os.makedirs(os.path.dirname(output), exist_ok=True)

    print(f"=== Rendering {args.unit} | anim={args.anim} | dirs={args.directions} | frame={args.frame_size}px ===")

    # Setup scene
    scene = setup_scene(resolution=args.frame_size, samples=args.samples)
    if args.threads > 0:
        scene.render.threads_mode = 'FIXED'
        scene.render.threads = args.threads

    # Build unit
    print("Building unit model and rig...")
    rig = _as_rig(UNIT_BUILDERS[args.unit]())

    if args.anim not in rig.animations:
        print(f"ERROR: Unit '{args.unit}' has no anim '{args.anim}'. "
              f"Available: {', '.join(rig.animations.keys())}")
        sys.exit(1)
    animation = rig.animations[args.anim]
    if hasattr(animation, 'activate'):
        animation.activate()
    frames_per_dir = animation.frames

    # Setup rendering environment
    setup_lighting()
    if args.shadow == 'soft':
        _soften_unit_shadow()
    add_shadow_catcher()

    # Camera setup for units — closer, smaller ortho scale.
    # The ground point (0, 0, 0) lands at x = 50 %, y = 72 % of the frame
    # (64, 92.5 in a 128 px cell) for every unit.
    setup_camera(ortho_scale=3.5, target_z=0.9, elevation=30, azimuth=45, distance=20)

    setup_compositing()

    # Temp directory for individual frames
    import tempfile
    tmp_dir = tempfile.mkdtemp(prefix="unit_render_")

    # Render each direction
    all_frames = []
    labels = _direction_labels(args.directions)

    for n, dir_idx in enumerate(rows):
        yaw = _direction_yaw(dir_idx, args.directions, legacy=args.legacy_directions)
        print(f"\n  Direction {n + 1}/{len(rows)}: {labels[dir_idx]} (yaw {yaw:.0f}°) ...")

        rig.root.rotation_euler = (0, 0, math.radians(yaw))
        bpy.context.view_layer.update()

        dir_frames = _render_frames(scene, animation, dir_idx, tmp_dir)
        all_frames.append(dir_frames)
        print(f"    Rendered {len(dir_frames)} frames")

    # Composite sprite sheet
    print(f"\nCompositing sprite sheet ({frames_per_dir} frames × {len(rows)} directions)...")
    _composite_sprite_sheet(all_frames, frames_per_dir, args.frame_size, output,
                            clean_alpha=args.shadow == 'soft')

    # Write metadata
    _write_metadata(output, args.unit, args.anim, [labels[i] for i in rows],
                    frames_per_dir, args.frame_size)

    # Cleanup temp frames
    import shutil
    shutil.rmtree(tmp_dir, ignore_errors=True)

    # Optionally save blend file
    if args.blend_output:
        bpy.ops.wm.save_as_mainfile(filepath=args.blend_output)
        print(f"Blend file: {args.blend_output}")

    print(f"\nDone! Sprite sheet: {output}")
    print(f"  {frames_per_dir} frames × {len(rows)} directions = {frames_per_dir * len(rows)} cells")
    print(f"  Sheet size: {frames_per_dir * args.frame_size} × {len(rows) * args.frame_size} px")


if __name__ == "__main__":
    main()
