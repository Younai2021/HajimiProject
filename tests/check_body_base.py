"""Verify the independent, released mannequin on the saved Blender timeline.

Load Hajimi-Base.blend in background Blender and run this script. Optionally
pass a first and last frame after -- to check a subset of the performance.
"""
from pathlib import Path
import sys
import bpy
import numpy as np

sys.dont_write_bytecode = True
sys.path.insert(0, str(Path(__file__).resolve().parent))
from check_figure import attr_values, linked_parts, require, Surface, _components, _ints, _rings


def check(start, end):
    scene = bpy.context.scene
    require(scene.frame_start <= start <= end <= scene.frame_end, 'Invalid frame range')
    parts = linked_parts()
    require(not set(parts).intersection({'Bodice','Arm.L','Arm.R','Skirt','Lining','Leg.L','Leg.R'}),
            'Open the independent mannequin')
    body = parts['Body']
    require('自然体' not in body.data.shape_keys.key_blocks, 'Natural shape must be Basis')
    body.data.calc_loop_triangles()
    faces = _ints(body.data.loop_triangles, 'vertices', 3)
    pieces = sorted(_components(faces), key=len, reverse=True)
    require(len(pieces) == 11, 'Expected one body and ten nail plates')
    main = pieces[0]
    rings = list(_rings(faces))
    require(len(rings) == 1 and len(rings[0]) == 66, 'Expected only one neck opening')
    skin = Surface(faces[main])
    failed = []
    for frame in range(start, end+1):
        scene.frame_set(frame)
        obj = body.evaluated_get(bpy.context.evaluated_depsgraph_get())
        co = attr_values(obj.data.vertices, 3, 'co')
        require(np.isfinite(co).all(), f'Non-finite coordinates on frame {frame}')
        skin.update(co)
        hits = skin.tree.overlap(skin.tree)
        if hits:
            failed.append((frame, len(hits)))
        if frame % 60 == 0:
            print('Checked', frame, flush=True)
    require(not failed, f'Body intersections (frame, count): {failed[:10]}')
    print(f'Frames {start} to {end}: connected body clear.', flush=True)


if __name__ == '__main__':
    s = bpy.context.scene
    args = sys.argv[sys.argv.index('--')+1:] if '--' in sys.argv else []
    if args:
        check(*map(int, args))
    else:
        check(s.frame_start, s.frame_end)
