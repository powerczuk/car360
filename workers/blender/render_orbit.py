"""Blender 4.3 headless orbit renderer for car360.

Loads mesh.glb, centers it, lights it, and renders 60 frames of an orbit
around the bounding box. Outputs PNGs as frame_0001.png..frame_0060.png.

Invoke (NOT directly with python -- via Blender):
    blender --background --python render_orbit.py -- \\
        --mesh /path/to/mesh.glb --out /path/to/frames --frames 60

Communication protocol -- print to stdout (always flushed):
    PROGRESS:render:<frame>/<total>
    RESULT:<frames_dir>
    ERROR:<message>           # then exit 1
"""
from __future__ import annotations

import argparse
import math
import sys
from pathlib import Path

# bpy is only importable inside Blender's bundled Python.
try:
    import bpy
    import mathutils
except ImportError as e:  # pragma: no cover -- only reachable outside Blender
    sys.stdout.write(f"ERROR:bpy not available; run inside Blender ({e})\n")
    sys.stdout.flush()
    sys.exit(1)


def _flush_print(line: str) -> None:
    sys.stdout.write(line + "\n")
    sys.stdout.flush()


def _fail(msg: str) -> None:
    _flush_print(f"ERROR:{msg}")
    sys.exit(1)


def parse_args() -> argparse.Namespace:
    # Blender passes any args after `--` to the script.
    argv = sys.argv
    if "--" in argv:
        argv = argv[argv.index("--") + 1 :]
    else:
        argv = []
    parser = argparse.ArgumentParser(description="Orbit render of a GLB")
    parser.add_argument("--mesh", required=True, help="Path to mesh.glb")
    parser.add_argument("--out", required=True, help="Output frames directory")
    parser.add_argument("--frames", type=int, default=60, help="Number of frames")
    parser.add_argument("--width", type=int, default=1920)
    parser.add_argument("--height", type=int, default=1080)
    parser.add_argument(
        "--engine", default="BLENDER_EEVEE_NEXT", help="Blender render engine"
    )
    return parser.parse_args(argv)


def reset_scene() -> None:
    bpy.ops.wm.read_factory_settings(use_empty=True)


def import_glb(path: str) -> bpy.types.Object:
    bpy.ops.import_scene.gltf(filepath=path)
    # Collect all newly imported mesh-bearing objects into one parented to a
    # fresh empty so transforms apply uniformly.
    mesh_objs = [o for o in bpy.context.selected_objects if o.type == "MESH"]
    if not mesh_objs:
        raise RuntimeError("imported GLB contains no meshes")

    empty = bpy.data.objects.new("car_root", None)
    bpy.context.collection.objects.link(empty)
    for o in mesh_objs:
        o.parent = empty
    return empty


def center_and_normalize(root: bpy.types.Object) -> tuple[mathutils.Vector, float]:
    """Translate the mesh so its bbox center is at origin, return bbox + max_dim."""
    bpy.context.view_layer.update()
    coords = []
    for child in root.children_recursive:
        if child.type != "MESH":
            continue
        for v in child.bound_box:
            coords.append(child.matrix_world @ mathutils.Vector(v))
    if not coords:
        raise RuntimeError("no mesh vertices found")

    minc = mathutils.Vector(
        (min(c.x for c in coords), min(c.y for c in coords), min(c.z for c in coords))
    )
    maxc = mathutils.Vector(
        (max(c.x for c in coords), max(c.y for c in coords), max(c.z for c in coords))
    )
    center = (minc + maxc) * 0.5
    dims = maxc - minc

    # Translate so center of bbox is at world origin, and so the mesh sits on
    # the ground plane (z=0 at the bottom of the bbox).
    root.location = -center + mathutils.Vector((0.0, 0.0, dims.z * 0.5))

    # Auto-detect orientation: longest horizontal axis is the car length.
    # Rotate so length is along +Y (Blender's "forward" relative to default cam).
    if dims.x > dims.y:
        root.rotation_euler = (0.0, 0.0, math.radians(90))

    diag = math.sqrt(dims.x ** 2 + dims.y ** 2 + dims.z ** 2)
    return dims, diag


def setup_lighting() -> None:
    # 3-point lighting: key (top-front-right), fill (front-left), rim (back).
    def add_area(name: str, location, energy: float, size: float = 3.0) -> None:
        bpy.ops.object.light_add(type="AREA", location=location)
        light = bpy.context.object
        light.name = name
        light.data.energy = energy
        light.data.size = size

    add_area("key", (3.0, -3.0, 4.0), 1500.0, 3.0)
    add_area("fill", (-3.0, -2.5, 3.0), 600.0, 2.5)
    add_area("rim", (0.0, 3.0, 3.5), 900.0, 3.0)

    # White background world.
    world = bpy.data.worlds.new("car360_world") if not bpy.data.worlds else bpy.data.worlds[0]
    world.use_nodes = True
    bg = world.node_tree.nodes.get("Background")
    if bg:
        bg.inputs[0].default_value = (1.0, 1.0, 1.0, 1.0)
        bg.inputs[1].default_value = 1.0
    bpy.context.scene.world = world


def setup_ground_shadow_catcher(size: float) -> None:
    bpy.ops.mesh.primitive_plane_add(size=size * 6, location=(0, 0, 0))
    ground = bpy.context.object
    ground.name = "shadow_catcher"
    # Eevee Next doesn't fully support shadow catcher; emulate with subtle gray.
    mat = bpy.data.materials.new("ground_mat")
    mat.use_nodes = True
    principled = mat.node_tree.nodes.get("Principled BSDF")
    if principled:
        principled.inputs["Base Color"].default_value = (0.92, 0.92, 0.92, 1.0)
        principled.inputs["Roughness"].default_value = 0.9
    ground.data.materials.append(mat)


def setup_camera(target_height: float, radius: float) -> bpy.types.Object:
    bpy.ops.object.camera_add(location=(radius, -radius, target_height * 0.6))
    cam = bpy.context.object
    cam.data.lens = 50
    # Track to origin via constraint
    track = cam.constraints.new("TRACK_TO")
    track.target = bpy.data.objects.new("camera_target", None)
    bpy.context.collection.objects.link(track.target)
    track.target.location = (0.0, 0.0, target_height * 0.4)
    track.track_axis = "TRACK_NEGATIVE_Z"
    track.up_axis = "UP_Y"
    bpy.context.scene.camera = cam
    return cam


def render_orbit(
    cam: bpy.types.Object,
    radius: float,
    target_height: float,
    out_dir: Path,
    total_frames: int,
    width: int,
    height: int,
    engine: str,
) -> None:
    scene = bpy.context.scene
    scene.render.engine = engine
    scene.render.resolution_x = width
    scene.render.resolution_y = height
    scene.render.resolution_percentage = 100
    scene.render.image_settings.file_format = "PNG"
    scene.render.film_transparent = False
    if engine == "BLENDER_EEVEE_NEXT" and hasattr(scene, "eevee"):
        scene.eevee.taa_render_samples = 32

    out_dir.mkdir(parents=True, exist_ok=True)

    for i in range(total_frames):
        angle = (i / total_frames) * math.tau
        cam.location = (
            math.cos(angle) * radius,
            math.sin(angle) * radius,
            target_height * 0.6,
        )
        scene.render.filepath = str(out_dir / f"frame_{i + 1:04d}.png")
        bpy.ops.render.render(write_still=True)
        _flush_print(f"PROGRESS:render:{i + 1}/{total_frames}")


def main() -> None:
    args = parse_args()
    if not Path(args.mesh).exists():
        _fail(f"mesh not found: {args.mesh}")
        return
    try:
        reset_scene()
        root = import_glb(args.mesh)
        dims, diag = center_and_normalize(root)
        setup_lighting()
        setup_ground_shadow_catcher(max(dims.x, dims.y, dims.z))
        # Distance: 1.4x the bbox diagonal keeps the car centered in frame.
        radius = max(diag * 1.4, 4.0)
        cam = setup_camera(target_height=dims.z, radius=radius)
        render_orbit(
            cam=cam,
            radius=radius,
            target_height=dims.z,
            out_dir=Path(args.out),
            total_frames=args.frames,
            width=args.width,
            height=args.height,
            engine=args.engine,
        )
        _flush_print(f"RESULT:{Path(args.out).resolve()}")
    except Exception as e:
        _fail(str(e))


if __name__ == "__main__":
    main()
