#!/usr/bin/env python3
"""
Render every map prop (blender/buildings/props.py) to client/public/assets/props/.

Plain Python driver: starts one Blender per prop through render_building.py,
a few at a time, with the same camera and lighting as the buildings and no
ground plate or shadow.

Usage:
  python3 blender/render_props.py
  python3 blender/render_props.py --only tree_a,flag --samples 96 --jobs 3
  CYCLES_DEVICE=CPU python3 blender/render_props.py     # keep the GPU free

Afterwards tight-crop them:
  python3 blender/crop_building_assets.py --dir client/public/assets/props
"""

import argparse
import os
import subprocess
from concurrent.futures import ThreadPoolExecutor

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
OUT_DIR = os.path.join(ROOT, "client", "public", "assets", "props")

PROPS = ['tree_a', 'tree_b', 'tree_c', 'rock', 'berryBush', 'goldOre',
         'rubble_small', 'rubble_large', 'construction', 'flag']


def render(name, args):
    out = os.path.join(OUT_DIR, f"{name}.png")
    cmd = [args.blender, "--background", "--python", os.path.join(HERE, "render_building.py"), "--",
           "--age", args.age, "--building", name, "--no-ground", "--no-shadow",
           "--samples", str(args.samples), "--resolution", str(args.resolution), "--output", out]
    res = subprocess.run(cmd, capture_output=True, text=True)
    ok = res.returncode == 0 and os.path.exists(out) and "Traceback" not in res.stderr
    print(f"{'ok  ' if ok else 'FAIL'} {name} -> {out}")
    if not ok:
        print(res.stdout[-1500:], res.stderr[-1500:])
    return ok


def main():
    parser = argparse.ArgumentParser(description="Render map props.")
    parser.add_argument("--only", default=None, help="Comma-separated prop names. Default: all")
    parser.add_argument("--age", default="medieval", help="Material palette to use. Default: medieval")
    parser.add_argument("--samples", type=int, default=96)
    parser.add_argument("--resolution", type=int, default=1024)
    parser.add_argument("--jobs", type=int, default=3, help="Blender processes to run at once")
    parser.add_argument("--blender", default=os.path.expanduser("~/.local/bin/blender"))
    args = parser.parse_args()

    names = args.only.split(",") if args.only else PROPS
    os.makedirs(OUT_DIR, exist_ok=True)
    with ThreadPoolExecutor(max_workers=args.jobs) as pool:
        results = list(pool.map(lambda n: render(n, args), names))
    print(f"\n{sum(results)}/{len(names)} props rendered.")


if __name__ == "__main__":
    main()
