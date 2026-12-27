"""Second pass on the v0.9 calibrated Siroino assembly.
Run Blender --background --disable-autoexec <assembly> -P body_finish.py
-- <new.blend>. The control cage, original shapes and rest rig stay editable.
"""
from pathlib import Path
import sys
import bpy
import numpy as np
sys.dont_write_bytecode=True
sys.path.insert(0,str(Path(__file__).resolve().parent))
from actions import animate

def ease(x,lo,hi):
    t=np.clip((x-lo)/(hi-lo),0,1)
    return t*t*(3.-2.*t)

def contour(p):
    """Smooth the rib and midriff transition in the oblique mannequin view.
    Keep scapulae, clavicles, arm sockets and the exposed neck rim in place.
    """
    x,y,z=p.T
    a=np.abs(x)
    def arc(cx,cz,sx,sz):
        return np.exp(-(((a-cx)/sx)**2+((z-cz)/sz)**2))
    support=ease(-y,.014,.072)*(1-ease(a,.088,.123))*ease(z,1.070,1.148)*(1-ease(z,1.236,1.275))
    rib=arc(.055,1.199,.045,.050)
    shift=.011*arc(0,1.206,.031,.047)-.010* rib+.002*arc(.058,1.163,.055,.016)
    # Upper quadriceps flow into the medial patellar edge a little later.
    leg=ease(z,.53,.64)*(1-ease(z,.72,.817))*ease(a,.045,.123)
    return np.column_stack((x+np.sign(x)*.0045*leg,y+shift*support,
                            z-.014*arc(.053,1.208,.090,.064)*support))

def update_mesh(body):
    g=body.data
    if body.get('Hajimi body pass') or len(g.vertices)!=8421:
        raise ValueError('Expected calibrated Siroino PC v0.9')
    for seq in [g.vertices]+[k.data for k in g.shape_keys.key_blocks]:
        p=np.empty((len(seq),3),np.float32)
        seq.foreach_get('co',p.ravel())
        seq.foreach_set('co',np.ascontiguousarray(contour(p),np.float32).ravel())
    g.update()
    body['Hajimi body pass']='0.10'

def hip_flexion(body):
    # Local post-skin restoration, only on the compressed side of the fold.
    # The back of the seat, inner knees, soles and spine stay unfiltered.
    label='髋部 · 屈曲过渡'
    rig=body.find_armature()
    region=body.vertex_groups.new(name=label)
    for v in body.data.vertices:
        x,y,z=v.co
        w=min((z-.75)/.08,(1.087-z)/.075,(-y+.04)/.08,1.)
        if w>0:region.add([v.index],w,'REPLACE')
    mod=body.modifiers.new(label,'CORRECTIVE_SMOOTH')
    mod.vertex_group=region.name
    mod.use_only_smooth=True
    mod.iterations=12
    mod.factor=0.
    for i,other in enumerate(body.modifiers):
        if other.type=='SUBSURF':
            body.modifiers.move(len(body.modifiers)-1,i)
            break
    driver=mod.driver_add('factor').driver
    for key,name in [('l','UpperLeg_L'),('r','UpperLeg_R'),('s','Spine')]:
        source=driver.variables.new()
        source.type='TRANSFORMS'
        source.name=key
        t=source.targets[0]
        t.id=rig
        t.bone_target=name
        t.transform_type='ROT_X'
        t.rotation_mode='SWING_TWIST_X'
        t.transform_space='LOCAL_SPACE'
    # A small amount on a seated rest, full correction on the deep dip.
    driver.expression='0.68 * min(1, max(0, (s - min(l, r) - 0.52) / 1.48))'
    bpy.context.view_layer.update()

def run(dest):
    if dest.exists() or dest==Path(bpy.data.filepath).resolve():raise FileExistsError(dest)
    body=bpy.data.objects['SiroinoSotai_PC']
    rig=body.find_armature()
    update_mesh(body)
    prev=rig.animation_data.action
    animate(rig,body)
    if prev and prev.users==0:bpy.data.actions.remove(prev)
    hip_flexion(body)
    for f in [1,270,300,410,1]:
        bpy.context.scene.frame_set(f)
        print(f,body.modifiers['髋部 · 屈曲过渡'].factor)
    bpy.ops.wm.save_as_mainfile(filepath=str(dest),compress=True)
if __name__=='__main__':run(Path(sys.argv[-1]).resolve())
