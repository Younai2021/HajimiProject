"""Read-only timeline checks. Run in a disposable Blender via scripts/check-glb.mjs.

For contact and collision checks alone:
  blender -b --factory-startup --disable-autoexec --python-exit-code 1 \
      blender/Hajimi.blend -P blender/quality.py -- [--full]
"""
import argparse
import json
import sys
from itertools import combinations
from pathlib import Path

import bpy
import numpy as np
from mathutils.bvhtree import BVHTree

sys.dont_write_bytecode = True
sys.path.insert(0, str(Path(__file__).resolve().parent))
from model_data import SCALE, attr_values, linked_parts, transform
from portable import cover_eye, packed_texture, validate_glb
from verify import BODY_REGIONS, BODY_TRACKS, body_regions


CONTACT_LIMIT = 2e-5  # Model units, after undoing the Blender scale.
POINTS_PER_OBJECT = 21
LOWER_BODY = ('Leg.R', 'Leg.L', 'Skirt')


def frame_list(scene, full):
    first, last = scene.frame_start, scene.frame_end
    if full:
        return range(first, last + 1)
    # Sample each action boundary and midpoint. Also catch the short blink,
    # alternating foot contacts and the hero pose in the authored performance.
    cuts = {first, last}
    cuts.update(m.frame for m in scene.timeline_markers if first <= m.frame <= last)
    cuts = sorted(cuts)
    frames = set(cuts) | {(a + b) // 2 for a, b in zip(cuts, cuts[1:])}
    frames.update(f for f in (16, 17, 18, 218, 238, 515) if first <= f <= last)
    return sorted(frames)


def check_legs(parts, dg, frame):
    objects = {key: parts[key].evaluated_get(dg) for key in LOWER_BODY}
    body = parts['Body'].evaluated_get(dg)
    if body.matrix_world != objects['Skirt'].matrix_world:
        raise RuntimeError(f'Frame {frame}: unexpected transform on Body')
    keys = body.data.shape_keys.key_blocks
    for key,(name,source) in BODY_TRACKS.items():
        cloth = parts[name].evaluated_get(dg)
        value = cloth.data.shape_keys.key_blocks[source].value
        error = abs(keys[key].value-value)
        if not np.isfinite(error) or error>1.e-5:
            raise RuntimeError(f'Frame {frame}: Body key {key} out of sync with clothing')
    points = attr_values(body.data.vertices,3,'co')
    if not np.isfinite(points).all():
        raise RuntimeError(f'Frame {frame}: non-finite Body geometry')
    floor = float(transform(points,body.matrix_world)[:,2].min()) / SCALE
    if floor < -CONTACT_LIMIT:
        raise RuntimeError(f'Frame {frame}: Body passes through the ground ({floor:.6g})')
    weights = [obj.data.shape_keys.key_blocks['指星'].value for obj in objects.values()]
    if not np.isfinite(weights).all() or np.ptp(weights) > 1e-4:
        raise RuntimeError(f'Frame {frame}: inconsistent 指星 weights {weights}')

    trees, soles = {}, []
    for key, obj in objects.items():
        # FromObject uses object-local coordinates. All three surfaces share
        # the rig transform. Never intersect trees in different spaces.
        if obj.matrix_world != objects['Skirt'].matrix_world:
            raise RuntimeError(f'Frame {frame}: unexpected transform on {key}')
        coords = attr_values(obj.data.vertices, 3, 'co')
        if not np.isfinite(coords).all():
            raise RuntimeError(f'Frame {frame}: non-finite geometry on {key}')
        if key.startswith('Leg.'):
            soles.append(float(transform(coords, obj.matrix_world)[:, 2].min()) / SCALE)
        trees[key] = BVHTree.FromObject(obj, dg)
    for a, b in combinations(trees, 2):
        hits = trees[a].overlap(trees[b])
        if hits:
            raise RuntimeError(f'Frame {frame}: {a} overlaps {b} at {len(hits)} face pairs')
    # The higher foot may be in the air. The lower foot must touch z = 0.
    if not np.isfinite(soles).all() or abs(min(soles)) > CONTACT_LIMIT:
        raise RuntimeError(f'Frame {frame}: sole heights R/L {soles} in model units')
    return soles


def body_probes(mesh):
    # Do not rely on vertex ordering after welding. Sample each source patch,
    # both feet and the most displaced point of every nonempty corrective.
    labels = body_regions(mesh)
    corners = np.empty(len(mesh.loops),dtype=np.int32)
    counts = np.empty(len(mesh.polygons),dtype=np.int32)
    mesh.loops.foreach_get('vertex_index',corners)
    mesh.polygons.foreach_get('loop_total',counts)
    per_corner = np.repeat(labels,counts)
    xyz = attr_values(mesh.vertices,3,'co')
    selected = []
    for zone in range(1,len(BODY_REGIONS)+1):
        ids = np.unique(corners[per_corner==zone])
        selected.extend(ids[xyz[ids].argmin(axis=0)])
        selected.extend(ids[xyz[ids].argmax(axis=0)])
        selected.extend(ids[np.linspace(0,len(ids)-1,5).round().astype(int)])
    for key in list(mesh.shape_keys.key_blocks)[1:]:
        delta = attr_values(key.data,3,'co')-xyz
        selected.append(np.argmax(np.sum(delta*delta,axis=1)))
    return np.unique(selected)


def points(obj, indices=None):
    # Curved earring wires are tessellated by the GLB exporter.
    curve = obj.type != 'MESH'
    mesh = obj.to_mesh() if curve else obj.data
    try:
        if indices is None:
            count = len(mesh.vertices)
            if not count:
                raise RuntimeError('Empty geometry on ' + obj.name)
            indices = np.linspace(0, count - 1, min(POINTS_PER_OBJECT, count)).round().astype(int)
        return indices, np.array([mesh.vertices[int(i)].co[:] for i in indices])
    finally:
        if curve:
            obj.to_mesh_clear()


def gltf_xyz(coords):
    # Blender Z-up to glTF Y-up, in metres. Keep the rest pose in mesh space.
    return (coords[:, (0, 2, 1)] * (1, 1, -1)).tolist()


def prepare_reference(scene, rig, parts, glb, folder):
    parts.pop('Swept', None)
    parts.update({o['portrait_id']: o for o in scene.objects if 'portrait_id' in o})
    attachments = [o for o in scene.objects if 'hajimi_attachment' in o and not o.hide_render]
    validate_glb(glb, parts, attachments, rig)
    folder.mkdir()
    (folder / 'atlas.png').write_bytes(packed_texture(parts['Face']).packed_file.data)
    iris = packed_texture(parts['Iris.L']).packed_file.data
    if iris != packed_texture(parts['Iris.R']).packed_file.data:
        raise RuntimeError('Expected the same packed iris sheet on both eyes')
    (folder / 'iris.jpg').write_bytes(iris)

    # The exchange format retracts the transparent optics on full closure.
    # Reproduce only this temporary geometry correction, without re-exporting.
    for key, obj in parts.items():
        if key.startswith(('Eyeball.', 'Iris.', 'Spark.')):
            cover_eye(obj, rig)
    objects = [*parts.values(), *attachments]
    samples, base = [], {}
    for obj in objects:
        obj.hide_set(False)
        indices, coords = points(obj, body_probes(obj.data) if obj==parts['Body'] else None)
        samples.append((obj, indices))
        keys = obj.data.shape_keys
        morphs = list(keys.key_blocks.keys())[1:] if keys else []
        base[obj.name] = dict(id=obj.get('portrait_id', obj.get('hajimi_id')),
                              xyz=gltf_xyz(coords), morphs=morphs)
        if obj==parts['Body']:
            # A fitting key can remain at zero throughout the timeline.
            # Verify its full displacement too, including sparse GLB targets.
            base[obj.name]['deltas'] = {
                key:gltf_xyz(attr_values(keys.key_blocks[key].data,3,'co')[indices]-coords)
                for key in morphs
            }
    return samples, base


def check(full, glb, folder):
    scene = bpy.context.scene
    rig = next(o for o in scene.objects if o.type == 'ARMATURE' and 'head' in o.data.bones)
    # Match portable.export_glb, irrespective of saved viewport overrides.
    rig.data.pose_position = 'POSE'
    rig.hide_set(False)
    for key in ('Expression', 'Swept', 'Look X', 'Look Y'):
        rig[key] = type(rig[key])()
    rig.update_tag()
    scene.frame_set(scene.frame_start)
    parts = linked_parts()
    frames = frame_list(scene, full)
    if glb:
        samples, base = prepare_reference(scene, rig, parts, glb, folder)
    poses = {}
    worst, peak = (0., scene.frame_start), np.zeros(2)
    for i, frame in enumerate(frames, 1):
        scene.frame_set(frame)
        dg = bpy.context.evaluated_depsgraph_get()
        soles = check_legs(parts, dg, frame)
        worst = max(worst, (abs(min(soles)), frame))
        peak = np.maximum(peak, soles)
        if glb:
            poses[frame] = {}
            for obj, indices in samples:
                current = obj.evaluated_get(dg)
                _, coords = points(current, indices)
                keys = current.data.shape_keys
                weights = [keys.key_blocks[k].value for k in base[obj.name]['morphs']]
                poses[frame][obj.name] = dict(xyz=gltf_xyz(transform(coords, current.matrix_world)),
                                              weights=weights)
        if i % 100 == 0:
            print(f'Checked {i}/{len(frames)} frames', flush=True)
    print(f'{len(frames)} frames: no leg/leg or leg/skirt overlaps. '
          f'Max contact error {worst[0]:.6g} at frame {worst[1]}, '
          f'max lift R/L {peak[0]:.5f}/{peak[1]:.5f} model units.', flush=True)
    if glb:
        data = dict(base=base, frames=poses, first=scene.frame_start, last=scene.frame_end,
                    fps=scene.render.fps / scene.render.fps_base)
        with (folder / 'reference.json').open('w', encoding='utf-8') as out:
            json.dump(data, out, separators=(',', ':'), ensure_ascii=False, allow_nan=False)


if __name__ == '__main__':
    if not bpy.app.background:
        raise RuntimeError('Run quality.py in a fresh background Blender process')
    parser = argparse.ArgumentParser(description='Check Hajimi contact and leg/skirt collisions.')
    parser.add_argument('--full', action='store_true', help='Evaluate the entire timeline')
    parser.add_argument('--glb', type=Path, help='GLB to compare with the loaded .blend')
    parser.add_argument('--samples', type=Path, help='New folder for the Three.js comparison')
    args = parser.parse_args(sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else [])
    if bool(args.glb) != bool(args.samples):
        parser.error('--glb and --samples must be supplied together')
    check(args.full, args.glb, args.samples)
